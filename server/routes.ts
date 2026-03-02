import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import multer from "multer";
import OpenAI from "openai";
import axios from "axios";
import fs from "fs";
import path from "path";
import FormData from "form-data";
import crypto from "crypto";
import { getPrice, PRICING_PLANS, SUBSCRIPTION_PLANS, TEST_MODE } from "../shared/schema";

const YM_TOKEN = process.env.YOOMONEY_ACCESS_TOKEN || "";
const YM_NOTIFY_SECRET = process.env.YOOMONEY_NOTIFICATION_SECRET || "";
const YM_API = "https://yoomoney.ru/api";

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
const KIE_UPLOAD_URL = "https://kieai.redpandaai.co/api/file-base64-upload";

async function uploadImageToKie(buffer: Buffer, filename: string): Promise<string> {
  const base64 = buffer.toString("base64");
  const ext = path.extname(filename).replace(".", "") || "jpg";
  const mimeType = `image/${ext === "jpg" ? "jpeg" : ext}`;
  const dataUrl = `data:${mimeType};base64,${base64}`;

  console.log(`[kie.ai] Uploading image: ${filename} (${buffer.length} bytes)`);

  const response = await axios.post(
    KIE_UPLOAD_URL,
    {
      base64Data: dataUrl,
      uploadPath: "images/product-cards",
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

  console.log(`[kie.ai] Upload response:`, JSON.stringify(response.data));

  if (response.data?.data?.downloadUrl) return response.data.data.downloadUrl;
  if (response.data?.data?.url) return response.data.data.url;
  if (response.data?.data?.fileUrl) return response.data.data.fileUrl;
  throw new Error(`Не удалось получить URL загруженного файла. Ответ: ${JSON.stringify(response.data)}`);
}

async function analyzeWithGpt(imageBase64: string, mimeType: string, notes?: string): Promise<any> {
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
            text: `Проанализируй этот товар и создай продающую карточку. Верни только JSON без пояснений.${notes ? `\n\nДополнительная информация от продавца: ${notes}` : ""}`,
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

async function createKieTask(
  imageUrl: string,
  prompt: string,
  model: string = "nano-banana-pro",
  aspectRatio: string = "1:1",
  resolution: string = "2K"
): Promise<string> {
  const fullPrompt = `${prompt}

Important requirements:
- Create a professional product card for marketplace
- Add Russian text overlays with the product benefits
- Use modern, clean design with gradient backgrounds
- Include decorative elements: badges, stars, icons
- Make it visually striking and sales-focused
- All text must be in Russian language
- High quality output`;

  const payload = {
    model,
    input: {
      prompt: fullPrompt,
      image_input: [imageUrl],
      aspect_ratio: aspectRatio,
      resolution,
      output_format: "png",
    },
  };

  console.log(`[kie.ai] Creating task with image URL: ${imageUrl.substring(0, 80)}...`);

  const response = await axios.post(
    `${KIE_BASE_URL}/jobs/createTask`,
    payload,
    {
      headers: {
        Authorization: `Bearer ${KIE_API_KEY}`,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    }
  );

  console.log(`[kie.ai] createTask response:`, JSON.stringify(response.data));

  if (response.data?.data?.taskId) return response.data.data.taskId;
  throw new Error(`Не удалось создать задачу в kie.ai. Ответ: ${JSON.stringify(response.data)}`);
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

      const model = (req.body?.model as string) || "nano-banana-pro";
      const aspectRatio = (req.body?.aspectRatio as string) || "1:1";
      const notes = (req.body?.notes as string) || "";
      const resolution = model === "nano-banana-2" ? "1K" : "2K";

      const generation = await storage.createGeneration({
        originalImageUrl: imageDataUrl,
        status: "analyzing",
        model,
        aspectRatio,
        notes: notes || null,
      });

      res.json({ id: generation.id, status: "analyzing" });

      (async () => {
        try {
          const analysis = await analyzeWithGpt(imageBase64, mimeType, notes);
          await storage.updateGeneration(generation.id, {
            gptAnalysis: analysis,
            status: "uploading",
          });

          let imageUrl: string;
          try {
            imageUrl = await uploadImageToKie(imageBuffer, filename);
            console.log(`[kie.ai] Image uploaded successfully: ${imageUrl}`);
          } catch (uploadErr: any) {
            const axiosData = uploadErr?.response?.data;
            console.error(`[kie.ai] Upload failed: ${uploadErr.message}`, axiosData ? JSON.stringify(axiosData) : "");
            throw new Error(`Ошибка загрузки изображения на kie.ai: ${uploadErr.message}${axiosData ? ` — ${JSON.stringify(axiosData)}` : ""}`);
          }

          await storage.updateGeneration(generation.id, { status: "generating" });

          const taskId = await createKieTask(imageUrl, analysis.prompt, model, aspectRatio, resolution);
          await storage.updateGeneration(generation.id, {
            kieTaskId: taskId,
            status: "generating",
          });
        } catch (err: any) {
          const axiosDetail = err?.response?.data ? ` [${JSON.stringify(err.response.data)}]` : "";
          const message = err.message || "Неизвестная ошибка";
          console.error(`[generate] Background task error: ${message}${axiosDetail}`);
          await storage.updateGeneration(generation.id, {
            status: "error",
            errorMessage: message + axiosDetail,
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
        } catch (kieErr: any) {
          console.error(`[poll] kie.ai status check failed for task ${generation.kieTaskId}:`, kieErr.message);
        }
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

  app.post("/api/payment/create", async (req: Request, res: Response) => {
    try {
      const { planId, planType } = req.body as { planId: string; planType: "single" | "package" | "subscription" };

      let plan: { price: number; starsIncluded: number; name: string } | undefined;
      if (planType === "single" || planType === "package") {
        plan = (PRICING_PLANS as readonly any[]).find((p: any) => p.id === planId);
      } else if (planType === "subscription") {
        plan = (SUBSCRIPTION_PLANS as readonly any[]).find((p: any) => p.id === planId);
      }
      if (!plan) return res.status(400).json({ error: "Тариф не найден" });

      const amount = getPrice(plan.price);
      const label = `${planType}-${planId}-${Date.now()}`;
      const comment = `КардоМатик: "${plan.name}"`;

      const wallet = process.env.VITE_YOOMONEY_WALLET || "";
      const params = new URLSearchParams({
        receiver: wallet,
        "quickpay-form": "button",
        sum: String(amount),
        label,
        comment,
        successURL: `${req.protocol}://${req.get("host")}/payment-success?label=${encodeURIComponent(label)}&stars=${plan.starsIncluded}`,
      });
      const url = `https://yoomoney.ru/quickpay/confirm.xml?${params.toString()}`;

      await storage.recordPayment({ label, starsToAdd: plan.starsIncluded, operationId: "", amount: String(amount) });

      return res.json({ url, label, stars: plan.starsIncluded });
    } catch (err: any) {
      console.error("[payment/create] error:", err.response?.data || err.message);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/payment/notify", (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, string>;
      console.log("[payment/notify] incoming:", JSON.stringify(body));

      if (YM_NOTIFY_SECRET) {
        const fields = [
          body.notification_type,
          body.operation_id,
          body.amount,
          body.currency,
          body.datetime,
          body.sender,
          body.codepro,
          YM_NOTIFY_SECRET,
          body.label,
        ].join("&");
        const expectedHash = crypto.createHash("sha1").update(fields).digest("hex");
        if (body.sha1_hash !== expectedHash) {
          console.warn("[payment/notify] invalid signature");
          return res.status(403).send("Invalid signature");
        }
      }

      const label = body.label || "";
      const parts = label.split("-");
      const planType = parts[0] as "single" | "package" | "subscription";
      const planId = parts[1];

      let starsToAdd = 0;
      if (planType === "single" || planType === "package") {
        const plan = (PRICING_PLANS as readonly any[]).find((p: any) => p.id === planId);
        if (plan) starsToAdd = plan.starsIncluded;
      } else if (planType === "subscription") {
        const plan = (SUBSCRIPTION_PLANS as readonly any[]).find((p: any) => p.id === planId);
        if (plan) starsToAdd = plan.starsIncluded;
      }

      console.log(`[payment/notify] label=${label} planType=${planType} planId=${planId} starsToAdd=${starsToAdd}`);

      storage.recordPayment({ label, starsToAdd, operationId: body.operation_id, amount: body.amount });

      res.status(200).send("OK");
    } catch (err: any) {
      console.error("[payment/notify] error:", err.message);
      res.status(500).send("Error");
    }
  });

  app.get("/api/payment/pending", async (req: Request, res: Response) => {
    const { label } = req.query as { label: string };
    const payment = await storage.getPaymentByLabel(label);
    if (!payment) return res.json({ found: false });
    res.json({ found: true, stars: payment.starsToAdd, confirmed: payment.confirmed });
  });

  app.post("/api/payment/confirm", async (req: Request, res: Response) => {
    const { label } = req.body as { label: string };
    if (!label) return res.status(400).json({ error: "label required" });
    const payment = await storage.confirmPayment(label);
    console.log(`[payment/confirm] label=${label} confirmed=${!!payment}`);
    res.json({ ok: true });
  });

  return httpServer;
}
