import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import multer from "multer";
import OpenAI from "openai";
import axios from "axios";
import path from "path";
import crypto from "crypto";

const YM_NOTIFY_SECRET = process.env.YOOMONEY_NOTIFICATION_SECRET || "";

const TEST_MODE = false;
function getTestPrice(realPrice: number): number {
  return TEST_MODE ? Math.max(1, Math.round(realPrice * 0.01)) : realPrice;
}

const PLAN_DATA: Record<string, { price: number; starsIncluded: number; name: string }> = {
  single:    { price: 400,  starsIncluded: 7,    name: "Поштучно" },
  start:     { price: 2500, starsIncluded: 70,   name: "Старт" },
  opt:       { price: 6000, starsIncluded: 210,  name: "Опт" },
  brand:     { price: 9000, starsIncluded: 360,  name: "Бренд" },
  mini:      { price: 1500, starsIncluded: 210,  name: "Мини" },
  standard:  { price: 4000, starsIncluded: 700,  name: "Стандарт" },
  unlimited: { price: 9000, starsIncluded: 2100, name: "Безлимит" },
};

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

  console.log(`[kie.ai] ▶ Uploading image: ${filename} (${buffer.length} bytes)`);

  const response = await axios.post(
    KIE_UPLOAD_URL,
    { base64Data: dataUrl, uploadPath: "images/product-cards", fileName: filename },
    {
      headers: { Authorization: `Bearer ${KIE_API_KEY}`, "Content-Type": "application/json" },
      timeout: 60000,
    }
  );

  console.log(`[kie.ai] Upload raw response:`, JSON.stringify(response.data));

  if (response.data?.data?.downloadUrl) {
    console.log(`[kie.ai] ✓ Got downloadUrl: ${response.data.data.downloadUrl}`);
    return response.data.data.downloadUrl;
  }
  if (response.data?.data?.url) {
    console.log(`[kie.ai] ✓ Got url: ${response.data.data.url}`);
    return response.data.data.url;
  }
  if (response.data?.data?.fileUrl) {
    console.log(`[kie.ai] ✓ Got fileUrl: ${response.data.data.fileUrl}`);
    return response.data.data.fileUrl;
  }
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
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: { url: `data:${mimeType};base64,${imageBase64}`, detail: "high" },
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

  console.log(`[kie.ai] ▶ Creating task model=${model} ratio=${aspectRatio} resolution=${resolution}`);
  console.log(`[kie.ai]   imageUrl=${imageUrl.substring(0, 80)}...`);

  const response = await axios.post(
    `${KIE_BASE_URL}/jobs/createTask`,
    payload,
    {
      headers: { Authorization: `Bearer ${KIE_API_KEY}`, "Content-Type": "application/json" },
      timeout: 30000,
    }
  );

  console.log(`[kie.ai] createTask response:`, JSON.stringify(response.data));

  if (response.data?.data?.taskId) {
    console.log(`[kie.ai] ✓ Task created taskId=${response.data.data.taskId}`);
    return response.data.data.taskId;
  }
  throw new Error(`Не удалось создать задачу в kie.ai. Ответ: ${JSON.stringify(response.data)}`);
}

async function getKieTaskResult(taskId: string): Promise<{ status: string; resultUrl?: string; error?: string }> {
  const response = await axios.get(`${KIE_BASE_URL}/jobs/recordInfo`, {
    params: { taskId },
    headers: { Authorization: `Bearer ${KIE_API_KEY}` },
    timeout: 15000,
  });

  const data = response.data?.data;
  if (!data) throw new Error("Нет данных от kie.ai");

  const state = data.state?.toLowerCase();
  console.log(`[kie.ai] ▶ Task ${taskId} state=${state}`);

  if (state === "success" || state === "completed") {
    const resultJson = data.resultJson ? JSON.parse(data.resultJson) : null;
    const imageUrls = resultJson?.resultUrls || resultJson?.images || [];
    const works = resultJson?.works || [];
    const videoUrl = works[0]?.video?.resource_without_watermark || works[0]?.video?.resource || null;
    const resultUrl = videoUrl || imageUrls[0] || null;
    console.log(`[kie.ai] ✓ Task ${taskId} SUCCESS resultUrl=${resultUrl}`);
    return { status: "success", resultUrl };
  } else if (state === "failed" || state === "error") {
    console.log(`[kie.ai] ✗ Task ${taskId} FAILED failMsg=${data.failMsg}`);
    return { status: "failed", error: data.failMsg || "Ошибка генерации" };
  } else {
    return { status: "processing" };
  }
}

async function createKieVideoTask(
  imageUrl: string,
  prompt: string,
  duration: number = 5,
): Promise<string> {
  const payload = {
    model: "kling-v1-5-standard",
    input: {
      prompt: prompt || "Smooth cinematic product showcase, slow rotation, professional studio lighting",
      image_input: [imageUrl],
      duration,
      aspect_ratio: "9:16",
    },
  };

  console.log(`[kie.ai] ▶ Creating VIDEO task model=kling-v1-5-standard duration=${duration}s`);

  const response = await axios.post(
    `${KIE_BASE_URL}/jobs/createTask`,
    payload,
    {
      headers: { Authorization: `Bearer ${KIE_API_KEY}`, "Content-Type": "application/json" },
      timeout: 30000,
    }
  );

  console.log(`[kie.ai] createVideoTask response:`, JSON.stringify(response.data));

  if (response.data?.data?.taskId) {
    console.log(`[kie.ai] ✓ Video task created taskId=${response.data.data.taskId}`);
    return response.data.data.taskId;
  }
  throw new Error(`Не удалось создать видео-задачу в kie.ai. Ответ: ${JSON.stringify(response.data)}`);
}

async function runOpenAITryon(
  personBuffer: Buffer,
  garmentBuffer: Buffer,
  personMime: string,
  garmentMime: string,
): Promise<string> {
  const personBase64 = personBuffer.toString("base64");
  const garmentBase64 = garmentBuffer.toString("base64");

  console.log(`[tryon] ▶ Analyzing garment with GPT-4o...`);

  const garmentAnalysis = await openai.chat.completions.create({
    model: "gpt-4o",
    max_tokens: 400,
    messages: [{
      role: "user",
      content: [
        { type: "text", text: "Describe this clothing item in detail for an AI image generator. Include: type of garment, exact color(s), fabric/material look, pattern if any, style (casual/formal/etc), key visual features. Be specific and concise. Reply in English." },
        { type: "image_url", image_url: { url: `data:${garmentMime};base64,${garmentBase64}` } }
      ]
    }]
  });

  const garmentDesc = garmentAnalysis.choices[0].message.content || "clothing item";
  console.log(`[tryon] ✓ Garment: ${garmentDesc.substring(0, 100)}...`);

  const personAnalysis = await openai.chat.completions.create({
    model: "gpt-4o",
    max_tokens: 300,
    messages: [{
      role: "user",
      content: [
        { type: "text", text: "Describe the person in this photo in detail: gender appearance, approximate age, hair color and style, skin tone, body build, pose, background. Reply in English, be concise." },
        { type: "image_url", image_url: { url: `data:${personMime};base64,${personBase64}` } }
      ]
    }]
  });

  const personDesc = personAnalysis.choices[0].message.content || "person standing";
  console.log(`[tryon] ✓ Person: ${personDesc.substring(0, 100)}...`);

  const dallePrompt = `Fashion photography, professional studio lighting. A person who is ${personDesc} wearing the following outfit: ${garmentDesc}. Full body shot showing the complete outfit. Clean background, high quality, photorealistic.`;

  console.log(`[tryon] ▶ Generating try-on image with DALL-E 3...`);

  const imageResponse = await openai.images.generate({
    model: "dall-e-3",
    prompt: dallePrompt.substring(0, 3500),
    n: 1,
    size: "1024x1792",
    quality: "standard",
  });

  const resultUrl = imageResponse.data[0]?.url;
  if (!resultUrl) throw new Error("DALL-E 3 не вернул изображение");

  console.log(`[tryon] ✓ Try-on image generated`);
  return resultUrl;
}

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {

  app.post("/api/generate", upload.single("image"), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        console.log(`[generate] ✗ No image provided`);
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

      console.log(`[generate] ▶ START file=${filename} size=${imageBuffer.length}b model=${model} ratio=${aspectRatio} notes="${notes.substring(0, 50)}${notes.length > 50 ? "..." : ""}"`);

      const generation = await storage.createGeneration({
        originalImageUrl: imageDataUrl,
        status: "analyzing",
        model,
        aspectRatio,
        notes: notes || null,
      });

      console.log(`[generate] ✓ Generation record created id=${generation.id}`);

      res.json({ id: generation.id, status: "analyzing" });
      console.log(`[generate] ✓ Response sent to client, starting background task`);

      (async () => {
        try {
          console.log(`[generate] ▶ GPT-4o analysis starting for id=${generation.id}...`);
          const analysis = await analyzeWithGpt(imageBase64, mimeType, notes);
          console.log(`[generate] ✓ GPT analysis done title="${analysis.title}" designStyle="${analysis.designStyle}"`);

          await storage.updateGeneration(generation.id, {
            gptAnalysis: analysis,
            status: "uploading",
          });
          console.log(`[generate] ✓ Status → uploading`);

          let imageUrl: string;
          try {
            imageUrl = await uploadImageToKie(imageBuffer, filename);
            console.log(`[generate] ✓ Image uploaded to kie.ai: ${imageUrl}`);
          } catch (uploadErr: any) {
            const axiosData = uploadErr?.response?.data;
            console.error(`[generate] ✗ kie.ai upload FAILED: ${uploadErr.message}`, axiosData ? JSON.stringify(axiosData) : "");
            throw new Error(`Ошибка загрузки изображения на kie.ai: ${uploadErr.message}${axiosData ? ` — ${JSON.stringify(axiosData)}` : ""}`);
          }

          await storage.updateGeneration(generation.id, { status: "generating" });
          console.log(`[generate] ✓ Status → generating`);

          const taskId = await createKieTask(imageUrl, analysis.prompt, model, aspectRatio, resolution);
          await storage.updateGeneration(generation.id, { kieTaskId: taskId, status: "generating" });
          console.log(`[generate] ✓ kie.ai task linked taskId=${taskId} id=${generation.id}`);

        } catch (err: any) {
          const axiosDetail = err?.response?.data ? ` [${JSON.stringify(err.response.data)}]` : "";
          const message = err.message || "Неизвестная ошибка";
          console.error(`[generate] ✗ BACKGROUND ERROR id=${generation.id}: ${message}${axiosDetail}`);
          await storage.updateGeneration(generation.id, {
            status: "error",
            errorMessage: message + axiosDetail,
          });
        }
      })();

    } catch (err: any) {
      console.error(`[generate] ✗ FATAL ERROR: ${err.message}`);
      res.status(500).json({ error: err.message || "Ошибка сервера" });
    }
  });

  app.post("/api/generate-video", upload.single("image"), async (req: Request, res: Response) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Изображение не загружено" });

      const imageBuffer = req.file.buffer;
      const filename = req.file.originalname || "product.jpg";
      const duration = parseInt(req.body?.duration as string) || 5;
      const prompt = (req.body?.prompt as string) || "";

      console.log(`[generate-video] ▶ START file=${filename} duration=${duration}s`);

      const generation = await storage.createGeneration({
        originalImageUrl: `data:${req.file.mimetype};base64,${imageBuffer.toString("base64")}`,
        status: "uploading",
        model: "kling-v1-5-standard",
        aspectRatio: "9:16",
        generationType: "video",
      } as any);

      res.json({ id: generation.id, status: "uploading" });

      (async () => {
        try {
          const imageUrl = await uploadImageToKie(imageBuffer, filename);
          console.log(`[generate-video] ✓ Image uploaded: ${imageUrl}`);
          await storage.updateGeneration(generation.id, { status: "generating" });

          const taskId = await createKieVideoTask(imageUrl, prompt, duration);
          await storage.updateGeneration(generation.id, { kieTaskId: taskId, status: "generating" });
          console.log(`[generate-video] ✓ Video task created taskId=${taskId} id=${generation.id}`);
        } catch (err: any) {
          console.error(`[generate-video] ✗ ERROR id=${generation.id}: ${err.message}`);
          await storage.updateGeneration(generation.id, { status: "error", errorMessage: err.message });
        }
      })();

    } catch (err: any) {
      console.error(`[generate-video] ✗ FATAL: ${err.message}`);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/generate-tryon", upload.fields([
    { name: "person", maxCount: 1 },
    { name: "garment", maxCount: 1 },
  ]), async (req: Request, res: Response) => {
    try {
      const files = req.files as Record<string, Express.Multer.File[]>;
      const personFile = files?.person?.[0];
      const garmentFile = files?.garment?.[0];

      if (!personFile || !garmentFile) {
        return res.status(400).json({ error: "Нужны оба фото: человека и одежды" });
      }

      console.log(`[generate-tryon] ▶ START person=${personFile.originalname} garment=${garmentFile.originalname}`);

      const generation = await storage.createGeneration({
        originalImageUrl: `data:${personFile.mimetype};base64,${personFile.buffer.toString("base64")}`,
        status: "generating",
        model: "gpt-4o-dalle3",
        aspectRatio: "9:16",
        generationType: "tryon",
      } as any);

      res.json({ id: generation.id, status: "generating" });

      (async () => {
        try {
          const resultUrl = await runOpenAITryon(
            personFile.buffer,
            garmentFile.buffer,
            personFile.mimetype,
            garmentFile.mimetype,
          );
          console.log(`[generate-tryon] ✓ Result url=${resultUrl.substring(0, 60)}... id=${generation.id}`);
          await storage.updateGeneration(generation.id, {
            status: "done",
            resultImageUrl: resultUrl,
          });
        } catch (err: any) {
          console.error(`[generate-tryon] ✗ ERROR id=${generation.id}: ${err.message}`);
          await storage.updateGeneration(generation.id, { status: "error", errorMessage: err.message });
        }
      })();

    } catch (err: any) {
      console.error(`[generate-tryon] ✗ FATAL: ${err.message}`);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/generation/:id", async (req: Request, res: Response) => {
    try {
      const generationId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const generation = await storage.getGeneration(generationId);
      if (!generation) {
        console.log(`[poll] ✗ id=${req.params.id} NOT FOUND`);
        return res.status(404).json({ error: "Не найдено" });
      }

      if (generation.status === "done" && generation.backgroundTaskId && !generation.backgroundImageUrl) {
        try {
          const bgResult = await getKieTaskResult(generation.backgroundTaskId);
          if (bgResult && bgResult.status === "success" && bgResult.resultUrl) {
            console.log(`[poll] ✓ id=${generation.id} BACKGROUND DONE (late) bgUrl=${bgResult.resultUrl}`);
            const updated = await storage.updateGeneration(generation.id, { backgroundImageUrl: bgResult.resultUrl });
            return res.json(updated);
          }
        } catch (bgErr: any) {
          console.error(`[poll] ✗ bg check FAILED: ${bgErr.message}`);
        }
      }

      if (generation.status === "generating" && generation.kieTaskId) {
        console.log(`[poll] ▶ id=${generation.id} status=${generation.status} taskId=${generation.kieTaskId} bgTaskId=${generation.backgroundTaskId}`);
        try {
          const checks: Promise<any>[] = [getKieTaskResult(generation.kieTaskId)];
          if (generation.backgroundTaskId && !generation.backgroundImageUrl) {
            checks.push(getKieTaskResult(generation.backgroundTaskId));
          }
          const [result, bgResult] = await Promise.all(checks);

          const updates: Partial<typeof generation> = {};

          if (bgResult && bgResult.status === "success" && bgResult.resultUrl) {
            console.log(`[poll] ✓ id=${generation.id} BACKGROUND DONE bgUrl=${bgResult.resultUrl}`);
            updates.backgroundImageUrl = bgResult.resultUrl;
          }

          if (result.status === "success" && result.resultUrl) {
            console.log(`[poll] ✓ id=${generation.id} CARD DONE resultUrl=${result.resultUrl}`);
            updates.status = "done";
            updates.resultImageUrl = result.resultUrl;
            const updated = await storage.updateGeneration(generation.id, updates);
            return res.json(updated);
          } else if (result.status === "failed") {
            console.log(`[poll] ✗ id=${generation.id} FAILED: ${result.error}`);
            updates.status = "error";
            updates.errorMessage = result.error || "Ошибка генерации";
            const updated = await storage.updateGeneration(generation.id, updates);
            return res.json(updated);
          } else {
            console.log(`[poll] … id=${generation.id} still processing`);
            if (Object.keys(updates).length > 0) {
              await storage.updateGeneration(generation.id, updates);
            }
          }
        } catch (kieErr: any) {
          console.error(`[poll] ✗ kie.ai check FAILED for taskId=${generation.kieTaskId}: ${kieErr.message}`);
        }
      }

      return res.json(generation);
    } catch (err: any) {
      console.error(`[poll] ✗ ERROR id=${req.params.id}: ${err.message}`);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/proxy-image", async (req: Request, res: Response) => {
    const url = req.query.url as string;
    if (!url) return res.status(400).json({ error: "url required" });
    try {
      const response = await axios.get(url, { responseType: "arraybuffer", timeout: 15000 });
      const contentType = response.headers["content-type"] || "image/png";
      res.set("Content-Type", contentType);
      res.set("Cache-Control", "public, max-age=86400");
      res.send(Buffer.from(response.data));
    } catch (err: any) {
      res.status(502).json({ error: "Failed to fetch image" });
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
      const { planId, planType } = req.body as { planId: string; planType: string };
      console.log(`[payment/create] ▶ START planId=${planId} planType=${planType}`);

      const plan = PLAN_DATA[planId];
      if (!plan) {
        console.log(`[payment/create] ✗ plan NOT FOUND planId=${planId}`);
        return res.status(400).json({ error: "Тариф не найден" });
      }
      console.log(`[payment/create] ✓ plan found: ${plan.name} price=${plan.price} stars=${plan.starsIncluded}`);

      const amount = getTestPrice(plan.price);
      const label = `${planType}-${planId}-${Date.now()}`;
      const comment = `КардоМатик: "${plan.name}"`;
      console.log(`[payment/create] ✓ amount=${amount}₽ (${TEST_MODE ? "TEST" : "REAL"}) label=${label}`);

      const wallet = process.env.VITE_YOOMONEY_WALLET || "";
      console.log(`[payment/create] ✓ wallet=${wallet ? wallet.substring(0, 6) + "..." : "NOT SET"}`);

      const host = req.get("host") || "localhost:5000";
      const proto = req.headers["x-forwarded-proto"] || req.protocol;
      const successURL = `${proto}://${host}/payment-success?label=${encodeURIComponent(label)}&stars=${plan.starsIncluded}`;
      console.log(`[payment/create] ✓ successURL=${successURL}`);

      const params = new URLSearchParams({
        receiver: wallet,
        "quickpay-form": "button",
        sum: String(amount),
        label,
        comment,
        successURL,
      });
      const url = `https://yoomoney.ru/quickpay/confirm.xml?${params.toString()}`;

      await storage.recordPayment({ label, starsToAdd: plan.starsIncluded, operationId: "", amount: String(amount) });
      console.log(`[payment/create] ✓ payment recorded in storage`);

      console.log(`[payment/create] ✓ DONE returning url`);
      return res.json({ url, label, stars: plan.starsIncluded });

    } catch (err: any) {
      console.error(`[payment/create] ✗ ERROR: ${err.message}`);
      if (!res.headersSent) {
        res.status(500).json({ error: err.message || "Внутренняя ошибка сервера" });
      }
    }
  });

  app.post("/api/payment/notify", (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, string>;
      console.log(`[payment/notify] ▶ INCOMING notification_type=${body.notification_type} amount=${body.amount} label=${body.label} sender=${body.sender}`);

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
          console.warn(`[payment/notify] ✗ signature MISMATCH expected=${expectedHash} got=${body.sha1_hash}`);
          return res.status(403).send("Invalid signature");
        }
        console.log(`[payment/notify] ✓ signature OK`);
      } else {
        console.log(`[payment/notify] ⚠ No notify secret set — skipping signature check`);
      }

      const label = body.label || "";
      const parts = label.split("-");
      const planId = parts[1];
      const plan = PLAN_DATA[planId];
      const starsToAdd = plan ? plan.starsIncluded : 0;

      console.log(`[payment/notify] ✓ parsed label=${label} planId=${planId} starsToAdd=${starsToAdd}`);

      if (!starsToAdd) {
        console.warn(`[payment/notify] ⚠ Unknown planId=${planId}, starsToAdd=0`);
      }

      storage.recordPayment({ label, starsToAdd, operationId: body.operation_id, amount: body.amount });
      storage.confirmPayment(label);
      console.log(`[payment/notify] ✓ payment recorded & confirmed operationId=${body.operation_id}`);

      res.status(200).send("OK");
    } catch (err: any) {
      console.error(`[payment/notify] ✗ ERROR: ${err.message}`);
      res.status(500).send("Error");
    }
  });

  app.get("/api/payment/pending", async (req: Request, res: Response) => {
    const { label } = req.query as { label: string };
    console.log(`[payment/pending] ▶ label=${label}`);
    const payment = await storage.getPaymentByLabel(label);
    if (!payment) {
      console.log(`[payment/pending] ✗ not found in storage`);
      return res.json({ found: false });
    }
    console.log(`[payment/pending] ✓ found confirmed=${payment.confirmed} stars=${payment.starsToAdd}`);
    res.json({ found: true, stars: payment.starsToAdd, confirmed: payment.confirmed });
  });

  app.get("/api/payment/verify", async (req: Request, res: Response) => {
    const { label } = req.query as { label: string };
    const token = process.env.YOOMONEY_ACCESS_TOKEN;
    console.log(`[payment/verify] ▶ label=${label} token=${token ? "set" : "NOT SET"}`);
    if (!label) return res.status(400).json({ error: "label required" });
    if (!token) {
      console.warn(`[payment/verify] ✗ YOOMONEY_ACCESS_TOKEN not set`);
      return res.status(503).json({ error: "Payment verification not configured" });
    }
    try {
      const parts = label.split("-");
      const planId = parts[1];
      const plan = PLAN_DATA[planId];
      const starsToAdd = plan ? plan.starsIncluded : 0;

      const body = new URLSearchParams({ label, records: "10", type: "deposition" });
      const ymRes = await axios.post("https://yoomoney.ru/api/operation-history", body.toString(), {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        timeout: 10000,
      });
      const operations = ymRes.data?.operations || [];
      console.log(`[payment/verify] ✓ YooMoney returned ${operations.length} operations for label=${label}`);

      const found = operations.find((op: any) => op.label === label && op.status === "success");
      if (found) {
        console.log(`[payment/verify] ✓ PAID operationId=${found.operation_id} amount=${found.amount} starsToAdd=${starsToAdd}`);
        await storage.recordPayment({ label, starsToAdd, operationId: found.operation_id, amount: String(found.amount) });
        await storage.confirmPayment(label);
        return res.json({ paid: true, stars: starsToAdd, operationId: found.operation_id, amount: found.amount });
      } else {
        console.log(`[payment/verify] ✗ NOT PAID yet for label=${label}`);
        return res.json({ paid: false, stars: starsToAdd });
      }
    } catch (err: any) {
      const status = err?.response?.status;
      const detail = err?.response?.data ? JSON.stringify(err.response.data) : err.message;
      console.error(`[payment/verify] ✗ ERROR status=${status}: ${detail}`);
      if (status === 401 || status === 403) {
        console.warn(`[payment/verify] ⚠ Token expired or invalid — payment cannot be verified via API`);
        return res.json({ paid: false, tokenExpired: true });
      }
      return res.status(500).json({ error: "Ошибка проверки платежа: " + detail });
    }
  });

  app.post("/api/payment/confirm", async (req: Request, res: Response) => {
    const { label } = req.body as { label: string };
    console.log(`[payment/confirm] ▶ label=${label}`);
    if (!label) {
      console.log(`[payment/confirm] ✗ label missing`);
      return res.status(400).json({ error: "label required" });
    }
    const payment = await storage.confirmPayment(label);
    console.log(`[payment/confirm] ${payment ? "✓ confirmed" : "✗ not found in storage"}`);
    res.json({ ok: true });
  });

  return httpServer;
}
