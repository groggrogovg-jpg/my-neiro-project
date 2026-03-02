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
import { Sparkles, History, ArrowRight, Zap, Target, Layers } from "lucide-react";
import type { Generation } from "@shared/schema";

export default function Home() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [activeGenerationId, setActiveGenerationId] = useState<string | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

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

  const generateMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("image", file);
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
    if (!selectedFile) return;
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
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="text-xs hidden sm:inline-flex">
              <Zap className="w-3 h-3 mr-1" />
              GPT-4o + Nano Banana Pro
            </Badge>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        {!activeGenerationId && !previewUrl && (
          <section className="mb-12 text-center">
            <div className="inline-flex items-center gap-2 bg-primary/10 text-primary px-3 py-1.5 rounded-full text-xs font-medium mb-4">
              <Sparkles className="w-3 h-3" />
              Нейросеть создаёт продающую карточку за минуты
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold text-foreground mb-3 tracking-tight">
              Загрузите фото —<br />
              <span className="text-primary">получите карточку</span>
            </h2>
            <p className="text-muted-foreground text-base max-w-xl mx-auto mb-8">
              ChatGPT анализирует товар и придумывает продающий текст, а Nano Banana Pro создаёт профессиональный дизайн карточки
            </p>
            <div className="flex flex-wrap justify-center gap-4 mb-8">
              {[
                { icon: Target, text: "Продающие заголовки" },
                { icon: Layers, text: "Инфографика" },
                { icon: Sparkles, text: "Профессиональный дизайн" },
              ].map(({ icon: Icon, text }) => (
                <div key={text} className="flex items-center gap-2 text-sm text-muted-foreground bg-card border border-card-border px-3 py-2 rounded-md">
                  <Icon className="w-4 h-4 text-primary" />
                  <span>{text}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            {isDone && activeGeneration ? (
              <ResultView
                generation={activeGeneration}
                onNewGeneration={handleNewGeneration}
              />
            ) : isProcessing && activeGeneration ? (
              <ProcessingView generation={activeGeneration} />
            ) : isError && activeGeneration ? (
              <ErrorView
                generation={activeGeneration}
                onRetry={handleNewGeneration}
              />
            ) : (
              <div className="space-y-4">
                <UploadZone
                  onFileSelect={handleFileSelect}
                  previewUrl={previewUrl}
                  disabled={generateMutation.isPending}
                />
                {selectedFile && (
                  <Button
                    className="w-full"
                    size="lg"
                    onClick={handleGenerate}
                    disabled={generateMutation.isPending}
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
                        Создать карточку товара
                        <ArrowRight className="w-4 h-4 ml-2" />
                      </>
                    )}
                  </Button>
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

function ProcessingView({ generation }: { generation: Generation }) {
  const steps = [
    { key: "analyzing", label: "Анализ товара (GPT-4o)", desc: "Изучаем фото и создаём продающий текст" },
    { key: "uploading", label: "Подготовка изображения", desc: "Загружаем фото для обработки" },
    { key: "generating", label: "Генерация карточки (Nano Banana Pro)", desc: "ИИ создаёт профессиональный дизайн" },
  ];

  const currentIdx = steps.findIndex((s) => s.key === generation.status);

  return (
    <Card className="p-6 space-y-6">
      <div className="text-center">
        <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-3">
          <Sparkles className="w-6 h-6 text-primary animate-pulse" />
        </div>
        <h3 className="font-semibold text-foreground mb-1">Создаём карточку товара</h3>
        <p className="text-sm text-muted-foreground">Обычно занимает 1–3 минуты</p>
      </div>
      <div className="space-y-4">
        {steps.map((step, idx) => {
          const isDone = idx < currentIdx;
          const isActive = idx === currentIdx;
          return (
            <div key={step.key} className="flex items-start gap-3">
              <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 transition-all ${
                isDone ? "bg-primary text-primary-foreground" :
                isActive ? "bg-primary/20 border-2 border-primary" :
                "bg-muted border-2 border-border"
              }`}>
                {isDone ? (
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                  </svg>
                ) : isActive ? (
                  <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                ) : null}
              </div>
              <div>
                <p className={`text-sm font-medium ${isActive ? "text-foreground" : isDone ? "text-foreground" : "text-muted-foreground"}`}>
                  {step.label}
                </p>
                {isActive && <p className="text-xs text-muted-foreground">{step.desc}</p>}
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
