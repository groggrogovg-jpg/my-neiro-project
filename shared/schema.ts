import { pgTable, text, varchar, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default("gen_random_uuid()"),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

export const generations = pgTable("generations", {
  id: varchar("id").primaryKey(),
  originalImageUrl: text("original_image_url").notNull(),
  gptAnalysis: jsonb("gpt_analysis"),
  kieTaskId: text("kie_task_id"),
  resultImageUrl: text("result_image_url"),
  status: text("status").notNull().default("pending"),
  errorMessage: text("error_message"),
  model: text("model").default("nano-banana-pro"),
  aspectRatio: text("aspect_ratio").default("1:1"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertGenerationSchema = createInsertSchema(generations).omit({
  createdAt: true,
});

export type InsertGeneration = z.infer<typeof insertGenerationSchema>;
export type Generation = typeof generations.$inferSelect;

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export type GptAnalysis = {
  title: string;
  description: string;
  benefits: string[];
  callToAction: string;
  designStyle: string;
  prompt: string;
};

export const MODELS = [
  {
    id: "nano-banana-2",
    name: "Nano Banana 2",
    description: "Быстрая генерация, 1K качество",
    stars: 3,
    resolution: "1K",
    badge: "Эконом",
  },
  {
    id: "nano-banana-pro",
    name: "Nano Banana Pro",
    description: "Максимальное качество, 2K",
    stars: 7,
    resolution: "2K",
    badge: "Премиум",
  },
] as const;

export type ModelId = (typeof MODELS)[number]["id"];

export const ASPECT_RATIOS = [
  {
    id: "1:1",
    label: "1:1",
    description: "Квадрат",
    marketplaces: ["Wildberries", "Ozon", "AliExpress"],
    recommended: true,
  },
  {
    id: "3:4",
    label: "3:4",
    description: "Портрет",
    marketplaces: ["Wildberries", "Ozon"],
    recommended: false,
  },
  {
    id: "4:3",
    label: "4:3",
    description: "Пейзаж",
    marketplaces: ["Яндекс Маркет", "Авито"],
    recommended: false,
  },
  {
    id: "9:16",
    label: "9:16",
    description: "Вертикальный",
    marketplaces: ["Stories", "TikTok Shop"],
    recommended: false,
  },
] as const;

export type AspectRatioId = (typeof ASPECT_RATIOS)[number]["id"];

export const INITIAL_STARS = 10;
