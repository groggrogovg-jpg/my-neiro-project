import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import multer from "multer";
import OpenAI from "openai";
import axios from "axios";
import fs from "fs";
import path from "path";
import FormData from "form-data";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Только изображения разрешены"));
  },
});

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const KIE_API_KEY = process.env.KIE_AI_API_KEY;
const KIE_BASE_URL = "https://api.kie.ai/api/v1";

async function uploadImageToKie(buffer: Buffer, filename: string): Promise<string> {
  const base64 = buffer.toString("base64");
  const ext = path.extname(filename).replace(".", "") || "jpg";
  const mimeType = `image/${ext === "jpg" ? "jpeg" : ext}`;

  const response = await axios.post(
    `${KIE_BASE_URL}/assets/upload/base64`,
    {
      file: `data:${mimeType};base64,${base64}`,
      fileName: filename,
    },
    {
      headers: {
        Authorization: `Bearer ${KIE_API_KEY}`,
        "Content-Type": "application/json",
      },
      timeout: 60000,
    }
  );

  if (response.data?.data?.url) return response.data.data.url;
  if (response.data?.data?.fileUrl) return response.data.data.fileUrl;
  throw new Error("Не удалось получить URL загруженного файла");
}

async function analyzeWithGpt(imageBase64: string, mimeType: string): Promise<any> {
  const systemPrompt = `Ты — топ-маркетолог мирового уровня и эксперт по созданию карточек товаров для маркетплейсов. 
Твоя задача: проанализировать фото товара и создать мощное продающее описание, а также написать детальный промпт для нейросети, которая создаст профессиональную карточку товара.

Ответь ТОЛЬКО в формате JSON без markdown, строго следуя этой структуре:
{
  "title": "Короткое продающее название (до 60 символов)",
  "description": "Продающее описание товара (2-3 предложения, подчёркивающие ценность)",
  "benefits": ["Преимущество 1", "Преимущество 2", "Преимущество 3", "Преимущество 4"],
  "callToAction": "Призыв к действию (до 30 символов)",
  "designStyle": "Описание стиля дизайна карточки",
  "prompt": "Детальный промпт на английском для нейросети (описание того, как изменить и оформить фото товара в профессиональную карточку для маркетплейса, включая: стиль фона, цветовую схему, расположение текстовых блоков, инфографику, логотип место, эффекты освещения, тени. Текст в карточке должен быть на РУССКОМ языке)"
}`;

  const response = await openai.chat.completions.create({
    model: "gpt-4o",
    messages: [
      {
        role: "system",
        content: systemPrompt,
      },
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: {
              url: `data:${mimeType};base64,${imageBase64}`,
              detail: "high",
            },
          },
          {
            type: "text",
            text: "Проанализируй этот товар и создай продающую карточку. Верни только JSON без пояснений.",
          },
        ],
      },
    ],
    max_tokens: 1500,
    temperature: 0.7,
  });

  const content = response.choices[0]?.message?.content || "";
  const cleaned = content.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
  return JSON.parse(cleaned);
}

async function createKieTask(imageUrl: string, prompt: string): Promise<string> {
  const fullPrompt = `${prompt}

Important requirements:
- Create a professional product card for marketplace
- Add Russian text overlays with the product benefits
- Use modern, clean design with gradient backgrounds
- Include decorative elements: badges, stars, icons
- Make it visually striking and sales-focused
- All text must be in Russian language
- High quality, 2K resolution output`;

  const response = await axios.post(
    `${KIE_BASE_URL}/jobs/createTask`,
    {
      model: "nano-banana-pro",
      input: {
        prompt: fullPrompt,
        image_input: [imageUrl],
        aspect_ratio: "1:1",
        resolution: "2K",
        output_format: "png",
      },
    },
    {
      headers: {
        Authorization: `Bearer ${KIE_API_KEY}`,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    }
  );

  if (response.data?.data?.taskId) return response.data.data.taskId;
  throw new Error("Не удалось создать задачу в kie.ai");
}

async function getKieTaskResult(taskId: string): Promise<{ status: string; resultUrl?: string; error?: string }> {
  const response = await axios.get(`${KIE_BASE_URL}/jobs/recordInfo`, {
    params: { taskId },
    headers: {
      Authorization: `Bearer ${KIE_API_KEY}`,
    },
    timeout: 15000,
  });

  const data = response.data?.data;
  if (!data) throw new Error("Нет данных от kie.ai");

  const state = data.state?.toLowerCase();

  if (state === "success" || state === "completed") {
    const resultJson = data.resultJson ? JSON.parse(data.resultJson) : null;
    const urls = resultJson?.resultUrls || resultJson?.images || [];
    const resultUrl = urls[0] || null;
    return { status: "success", resultUrl };
  } else if (state === "failed" || state === "error") {
    return { status: "failed", error: data.failMsg || "Ошибка генерации" };
  } else {
    return { status: "processing" };
  }
}

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  app.post("/api/generate", upload.single("image"), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Изображение не загружено" });
      }

      const imageBuffer = req.file.buffer;
      const mimeType = req.file.mimetype;
      const filename = req.file.originalname || "product.jpg";
      const imageBase64 = imageBuffer.toString("base64");
      const imageDataUrl = `data:${mimeType};base64,${imageBase64}`;

      const generation = await storage.createGeneration({
        originalImageUrl: imageDataUrl,
        status: "analyzing",
      });

      res.json({ id: generation.id, status: "analyzing" });

      (async () => {
        try {
          const analysis = await analyzeWithGpt(imageBase64, mimeType);
          await storage.updateGeneration(generation.id, {
            gptAnalysis: analysis,
            status: "uploading",
          });

          let imageUrl: string;
          try {
            imageUrl = await uploadImageToKie(imageBuffer, filename);
          } catch (uploadErr) {
            imageUrl = imageDataUrl;
          }

          await storage.updateGeneration(generation.id, { status: "generating" });

          const taskId = await createKieTask(imageUrl, analysis.prompt);
          await storage.updateGeneration(generation.id, {
            kieTaskId: taskId,
            status: "generating",
          });
        } catch (err: any) {
          await storage.updateGeneration(generation.id, {
            status: "error",
            errorMessage: err.message || "Неизвестная ошибка",
          });
        }
      })();
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Ошибка сервера" });
    }
  });

  app.get("/api/generation/:id", async (req: Request, res: Response) => {
    try {
      const generation = await storage.getGeneration(req.params.id);
      if (!generation) return res.status(404).json({ error: "Не найдено" });

      if (generation.status === "generating" && generation.kieTaskId) {
        try {
          const result = await getKieTaskResult(generation.kieTaskId);
          if (result.status === "success" && result.resultUrl) {
            const updated = await storage.updateGeneration(generation.id, {
              status: "done",
              resultImageUrl: result.resultUrl,
            });
            return res.json(updated);
          } else if (result.status === "failed") {
            const updated = await storage.updateGeneration(generation.id, {
              status: "error",
              errorMessage: result.error || "Ошибка генерации",
            });
            return res.json(updated);
          }
        } catch (_e) {}
      }

      return res.json(generation);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/generations", async (_req: Request, res: Response) => {
    try {
      const gens = await storage.listGenerations();
      res.json(gens);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return httpServer;
}
