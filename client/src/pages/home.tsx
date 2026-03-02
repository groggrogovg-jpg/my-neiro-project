import { useState, useCallback, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import UploadZone from "@/components/upload-zone";
import GenerationCard from "@/components/generation-card";
import ResultView from "@/components/result-view";
import { Sparkles, History, ArrowRight, Zap, Target, Layers, Star } from "lucide-react";
import type { Generation } from "@shared/schema";
import { MODELS, ASPECT_RATIOS, INITIAL_STARS, type ModelId, type AspectRatioId } from "@shared/schema";

const STARS_KEY = "kardo_stars";

function getStars(): number {
  const stored = localStorage.getItem(STARS_KEY);
  if (stored === null) {
    localStorage.setItem(STARS_KEY, String(INITIAL_STARS));
    return INITIAL_STARS;
  }
  return parseInt(stored, 10) || 0;
}

function setStars(n: number) {
  localStorage.setItem(STARS_KEY, String(Math.max(0, n)));
}

export default function Home() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [activeGenerationId, setActiveGenerationId] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<ModelId>("nano-banana-pro");
  const [selectedAspectRatio, setSelectedAspectRatio] = useState<AspectRatioId>("1:1");
  const [stars, setStarsState] = useState<number>(getStars);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const updateStars = (n: number) => {
    setStars(n);
    setStarsState(n);
  };

  const { data: generations = [] } = useQuery<Generation[]>({
    queryKey: ["/api/generations"],
    refetchInterval: 5000,
  });

  const { data: polledGeneration } = useQuery<Generation>({
    queryKey: ["/api/generation", activeGenerationId],
    enabled: !!activeGenerationId,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return 3000;
      return data.status === "done" || data.status === "error" ? false : 3000;
    },
    queryFn: async () => {
      const res = await fetch(`/api/generation/${activeGenerationId}`);
      if (!res.ok) throw new Error("Ошибка загрузки");
      const data = await res.json();
      if (data.status === "done" || data.status === "error") {
        queryClient.invalidateQueries({ queryKey: ["/api/generations"] });
      }
      return data;
    },
  });

  const activeGeneration = activeGenerationId
    ? (polledGeneration ?? generations.find((g) => g.id === activeGenerationId) ?? null)
    : null;

  useEffect(() => {
    if (!activeGenerationId && generations.length > 0) {
      const inProgress = generations.find(
        (g) => g.status === "generating" || g.status === "analyzing" || g.status === "uploading"
      );
      if (inProgress) {
        setActiveGenerationId(inProgress.id);
      }
    }
  }, [generations, activeGenerationId]);

  const currentModel = MODELS.find((m) => m.id === selectedModel)!;
  const canGenerate = stars >= currentModel.stars;

  const generateMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("image", file);
      formData.append("model", selectedModel);
      formData.append("aspectRatio", selectedAspectRatio);
      const response = await fetch("/api/generate", {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error || "Ошибка");
      }
      return response.json();
    },
    onSuccess: (data) => {
      const newStars = stars - currentModel.stars;
      updateStars(newStars);
      setActiveGenerationId(data.id);
      queryClient.invalidateQueries({ queryKey: ["/api/generations"] });
    },
    onError: (err: Error) => {
      toast({
        title: "Ошибка",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const handleFileSelect = useCallback((file: File) => {
    setSelectedFile(file);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setActiveGenerationId(null);
  }, []);

  const handleGenerate = () => {
    if (!selectedFile || !canGenerate) return;
    generateMutation.mutate(selectedFile);
  };

  const handleSelectHistory = (gen: Generation) => {
    setActiveGenerationId(gen.id);
    setSelectedFile(null);
    setPreviewUrl(null);
  };

  const handleNewGeneration = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setActiveGenerationId(null);
  };

  const isDone = activeGeneration?.status === "done";
  const isProcessing = activeGeneration && !["done", "error"].includes(activeGeneration.status);
  const isError = activeGeneration?.status === "error";

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-background/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-primary flex items-center justify-center flex-shrink-0">
              <Sparkles className="w-4 h-4 text-primary-foreground" />
            </div>
            <div>
              <h1 className="font-bold text-base leading-tight text-foreground tracking-tight">КардоМатик</h1>
              <p className="text-xs text-muted-foreground leading-none">ИИ-генератор карточек товаров</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Badge variant="secondary" className="text-xs hidden sm:inline-flex">
              <Zap className="w-3 h-3 mr-1" />
              GPT-4o + Nano Banana
            </Badge>
            <StarBalance stars={stars} />
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        {!activeGenerationId && !previewUrl && (
          <section className="mb-10 text-center">
            <div className="inline-flex items-center gap-2 bg-primary/10 text-primary px-3 py-1.5 rounded-full text-xs font-medium mb-4">
              <Sparkles className="w-3 h-3" />
              Нейросеть создаёт продающую карточку за минуты
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold text-foreground mb-3 tracking-tight">
              Загрузите фото —<br />
              <span className="text-primary">получите карточку</span>
            </h2>
            <p className="text-muted-foreground text-base max-w-xl mx-auto mb-6">
              ChatGPT анализирует товар и придумывает продающий текст, а Nano Banana создаёт профессиональный дизайн карточки
            </p>
            <div className="flex flex-wrap justify-center gap-3 mb-4">
              {[
                { icon: Target, text: "Продающие заголовки" },
                { icon: Layers, text: "Инфографика" },
                { icon: Sparkles, text: "Профессиональный дизайн" },
              ].map(({ icon: Icon, text }) => (
                <div key={text} className="flex items-center gap-2 text-sm text-muted-foreground bg-card border border-border px-3 py-2 rounded-md">
                  <Icon className="w-4 h-4 text-primary" />
                  <span>{text}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-5">
            {isDone && activeGeneration ? (
              <ResultView generation={activeGeneration} onNewGeneration={handleNewGeneration} />
            ) : isProcessing && activeGeneration ? (
              <ProcessingView generation={activeGeneration} />
            ) : isError && activeGeneration ? (
              <ErrorView generation={activeGeneration} onRetry={handleNewGeneration} />
            ) : (
              <div className="space-y-4">
                <UploadZone
                  onFileSelect={handleFileSelect}
                  previewUrl={previewUrl}
                  disabled={generateMutation.isPending}
                />

                <ModelSelector
                  selected={selectedModel}
                  onChange={setSelectedModel}
                  stars={stars}
                />

                <AspectRatioSelector
                  selected={selectedAspectRatio}
                  onChange={setSelectedAspectRatio}
                />

                {selectedFile && (
                  <div className="space-y-2">
                    {!canGenerate && (
                      <div className="text-center text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">
                        Недостаточно звёзд. Нужно {currentModel.stars} ⭐, у вас {stars} ⭐
                      </div>
                    )}
                    <Button
                      className="w-full"
                      size="lg"
                      onClick={handleGenerate}
                      disabled={generateMutation.isPending || !canGenerate}
                      data-testid="button-generate"
                    >
                      {generateMutation.isPending ? (
                        <>
                          <div className="w-4 h-4 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin mr-2" />
                          Запускаем анализ...
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4 mr-2" />
                          Создать карточку
                          <span className="ml-2 flex items-center gap-0.5 text-xs opacity-80">
                            ({currentModel.stars} <Star className="w-3 h-3 fill-current" />)
                          </span>
                          <ArrowRight className="w-4 h-4 ml-2" />
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm font-medium text-foreground">История</span>
              {generations.length > 0 && (
                <Badge variant="secondary" className="text-xs ml-auto">
                  {generations.length}
                </Badge>
              )}
            </div>
            {generations.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground text-sm">
                <History className="w-8 h-8 mx-auto mb-2 opacity-30" />
                <p>Здесь появятся ваши карточки</p>
              </div>
            ) : (
              <div className="space-y-3">
                {generations.map((gen) => (
                  <GenerationCard
                    key={gen.id}
                    generation={gen}
                    isActive={gen.id === activeGenerationId}
                    onClick={() => handleSelectHistory(gen)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function StarBalance({ stars }: { stars: number }) {
  const isEmpty = stars === 0;
  const isLow = stars > 0 && stars <= 3;
  return (
    <div
      data-testid="star-balance"
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-semibold border ${
        isEmpty
          ? "bg-destructive/10 border-destructive/30 text-destructive"
          : isLow
          ? "bg-yellow-500/10 border-yellow-500/30 text-yellow-600 dark:text-yellow-400"
          : "bg-primary/10 border-primary/20 text-primary"
      }`}
    >
      <Star className={`w-3.5 h-3.5 ${isEmpty || isLow ? "" : "fill-current"}`} />
      <span>{stars}</span>
    </div>
  );
}

function ModelSelector({
  selected,
  onChange,
  stars,
}: {
  selected: ModelId;
  onChange: (m: ModelId) => void;
  stars: number;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">Модель генерации</p>
      <div className="grid grid-cols-2 gap-3">
        {MODELS.map((model) => {
          const isSelected = selected === model.id;
          const canAfford = stars >= model.stars;
          return (
            <button
              key={model.id}
              data-testid={`model-${model.id}`}
              onClick={() => onChange(model.id)}
              className={`relative text-left rounded-lg border p-3 transition-all ${
                isSelected
                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                  : "border-border bg-card hover:border-primary/50"
              } ${!canAfford ? "opacity-60" : ""}`}
            >
              <div className="flex items-start justify-between gap-2 mb-1">
                <span className="text-sm font-semibold text-foreground leading-tight">{model.name}</span>
                <Badge
                  variant={model.badge === "Премиум" ? "default" : "secondary"}
                  className="text-xs flex-shrink-0"
                >
                  {model.badge}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mb-2">{model.description}</p>
              <div className="flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                <Star className="w-3 h-3 fill-current" />
                <span>{model.stars} звезды</span>
                {!canAfford && <span className="text-destructive ml-1">(не хватает)</span>}
              </div>
              {isSelected && (
                <div className="absolute top-2 right-2 w-2 h-2 rounded-full bg-primary" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AspectRatioSelector({
  selected,
  onChange,
}: {
  selected: AspectRatioId;
  onChange: (r: AspectRatioId) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">Соотношение сторон</p>
      <div className="grid grid-cols-4 gap-2">
        {ASPECT_RATIOS.map((ratio) => {
          const isSelected = selected === ratio.id;
          return (
            <button
              key={ratio.id}
              data-testid={`ratio-${ratio.id.replace(":", "x")}`}
              onClick={() => onChange(ratio.id)}
              title={ratio.marketplaces.join(", ")}
              className={`flex flex-col items-center gap-1 rounded-lg border p-2.5 transition-all ${
                isSelected
                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                  : "border-border bg-card hover:border-primary/50"
              }`}
            >
              <AspectRatioPreview ratio={ratio.id} isSelected={isSelected} />
              <span className={`text-xs font-medium ${isSelected ? "text-primary" : "text-foreground"}`}>
                {ratio.label}
              </span>
              <span className="text-[10px] text-muted-foreground text-center leading-tight">
                {ratio.description}
              </span>
            </button>
          );
        })}
      </div>
      <MarketplaceHints selectedRatio={selected} />
    </div>
  );
}

function AspectRatioPreview({ ratio, isSelected }: { ratio: string; isSelected: boolean }) {
  const dims: Record<string, { w: number; h: number }> = {
    "1:1": { w: 28, h: 28 },
    "3:4": { w: 21, h: 28 },
    "4:3": { w: 28, h: 21 },
    "9:16": { w: 16, h: 28 },
  };
  const d = dims[ratio] ?? { w: 28, h: 28 };
  return (
    <div
      className={`rounded border-2 transition-colors ${isSelected ? "border-primary bg-primary/20" : "border-muted-foreground/30 bg-muted"}`}
      style={{ width: d.w, height: d.h }}
    />
  );
}

function MarketplaceHints({ selectedRatio }: { selectedRatio: AspectRatioId }) {
  const ratio = ASPECT_RATIOS.find((r) => r.id === selectedRatio);
  if (!ratio) return null;
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/50 rounded-md px-3 py-2">
      <Target className="w-3 h-3 flex-shrink-0 text-primary" />
      <span>
        <span className="font-medium text-foreground">Рекомендуется для:</span>{" "}
        {ratio.marketplaces.join(", ")}
      </span>
    </div>
  );
}

function ProcessingView({ generation }: { generation: Generation }) {
  const steps = [
    { key: "analyzing", label: "Анализ товара (GPT-4o)", desc: "Изучаем фото и создаём продающий текст" },
    { key: "uploading", label: "Подготовка изображения", desc: "Загружаем фото для обработки" },
    { key: "generating", label: "Генерация карточки (Nano Banana)", desc: "ИИ создаёт профессиональный дизайн" },
  ];

  const currentIdx = steps.findIndex((s) => s.key === generation.status);
  const modelInfo = MODELS.find((m) => m.id === generation.model);

  return (
    <Card className="p-6 space-y-6">
      <div className="text-center">
        <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-3">
          <Sparkles className="w-6 h-6 text-primary animate-pulse" />
        </div>
        <h3 className="font-semibold text-foreground mb-1">Создаём карточку товара</h3>
        <p className="text-sm text-muted-foreground">Обычно занимает 1–3 минуты</p>
        {modelInfo && (
          <div className="inline-flex items-center gap-1.5 mt-2 text-xs text-muted-foreground bg-muted px-2.5 py-1 rounded-full">
            <Zap className="w-3 h-3" />
            {modelInfo.name} · {generation.aspectRatio}
          </div>
        )}
      </div>
      <div className="space-y-4">
        {steps.map((step, idx) => {
          const done = idx < currentIdx;
          const active = idx === currentIdx;
          return (
            <div key={step.key} className="flex items-start gap-3">
              <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 transition-all ${
                done ? "bg-primary text-primary-foreground" :
                active ? "bg-primary/20 border-2 border-primary" :
                "bg-muted border-2 border-border"
              }`}>
                {done ? (
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                  </svg>
                ) : active ? (
                  <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                ) : null}
              </div>
              <div>
                <p className={`text-sm font-medium ${active || done ? "text-foreground" : "text-muted-foreground"}`}>
                  {step.label}
                </p>
                {active && <p className="text-xs text-muted-foreground">{step.desc}</p>}
              </div>
            </div>
          );
        })}
      </div>
      {(generation.gptAnalysis as any)?.title && (
        <>
          <Separator />
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">GPT придумал название:</p>
            <p className="text-sm font-semibold text-foreground">{(generation.gptAnalysis as any).title}</p>
          </div>
        </>
      )}
    </Card>
  );
}

function ErrorView({ generation, onRetry }: { generation: Generation; onRetry: () => void }) {
  return (
    <Card className="p-6 text-center space-y-4">
      <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto">
        <svg className="w-6 h-6 text-destructive" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </div>
      <div>
        <h3 className="font-semibold text-foreground mb-1">Ошибка генерации</h3>
        <p className="text-sm text-muted-foreground">{generation.errorMessage || "Что-то пошло не так"}</p>
      </div>
      <Button onClick={onRetry} data-testid="button-retry">
        Попробовать снова
      </Button>
    </Card>
  );
}
