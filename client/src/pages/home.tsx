import { useState, useCallback, useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import UploadZone from "@/components/upload-zone";
import GenerationCard from "@/components/generation-card";
import ResultView from "@/components/result-view";
import {
  Sparkles, History, ArrowRight, Zap, Target, Layers, Star,
  ChevronLeft, ChevronRight, RulerIcon, AlignLeft, CreditCard, Loader2, RefreshCw,
} from "lucide-react";
import type { Generation } from "@shared/schema";
import { MODELS, ASPECT_RATIOS, INITIAL_STARS, starsToGenerations, type ModelId, type AspectRatioId } from "@shared/schema";

const STARS_KEY = "kardo_stars";

function getStars(): number {
  const stored = localStorage.getItem(STARS_KEY);
  if (stored === null) {
    localStorage.setItem(STARS_KEY, String(INITIAL_STARS));
    return INITIAL_STARS;
  }
  return parseInt(stored, 10) || 0;
}

function setStarsStorage(n: number) {
  localStorage.setItem(STARS_KEY, String(Math.max(0, n)));
}

type WizardStep = 1 | 2 | 3;

export default function Home() {
  const [currentStep, setCurrentStep] = useState<WizardStep>(1);
  const [stepDirection, setStepDirection] = useState<"forward" | "back">("forward");
  const [animating, setAnimating] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [notes, setNotes] = useState("");
  const [height, setHeight] = useState("");
  const [width, setWidth] = useState("");
  const [depth, setDepth] = useState("");

  const [selectedModel, setSelectedModel] = useState<ModelId>("nano-banana-pro");
  const [selectedAspectRatio, setSelectedAspectRatio] = useState<AspectRatioId>("1:1");

  const [activeGenerationId, setActiveGenerationId] = useState<string | null>(null);
  const [stars, setStars] = useState<number>(getStars);
  const pendingStarCostRef = useRef<number>(0);
  const [pendingPaymentLabel, setPendingPaymentLabel] = useState<string | null>(null);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const updateStars = (n: number) => {
    setStarsStorage(n);
    setStars(Math.max(0, n));
  };

  useEffect(() => {
    const pending = localStorage.getItem("kardo_pending_payment");
    if (!pending) return;
    let parsed: { label: string; stars: number };
    try { parsed = JSON.parse(pending); } catch { return; }
    const { label, stars: starsToAdd } = parsed;
    const creditedKey = `kardo_credited_${label}`;
    if (localStorage.getItem(creditedKey)) {
      localStorage.removeItem("kardo_pending_payment");
      return;
    }
    setPendingPaymentLabel(label);
    let attempts = 0;
    const maxAttempts = 24;

    const creditStars = (amount: number) => {
      const newStars = getStars() + amount;
      updateStars(newStars);
      localStorage.setItem(creditedKey, "1");
      localStorage.removeItem("kardo_pending_payment");
      setPendingPaymentLabel(null);
      toast({
        title: `+${amount} ⭐ зачислено!`,
        description: "Звёзды добавлены на ваш баланс. Приятной работы!",
      });
    };

    const interval = setInterval(async () => {
      attempts++;
      try {
        const res = await fetch(`/api/payment/verify?label=${encodeURIComponent(label)}`);
        if (res.ok) {
          const data = await res.json();
          if (data.paid) {
            clearInterval(interval);
            creditStars(data.stars || starsToAdd);
            return;
          }
          if (data.tokenExpired) {
            clearInterval(interval);
            return;
          }
        } else {
          const res2 = await fetch(`/api/payment/pending?label=${encodeURIComponent(label)}`);
          if (res2.ok) {
            const data2 = await res2.json();
            if (data2.found && data2.confirmed) {
              clearInterval(interval);
              creditStars(data2.stars || starsToAdd);
              return;
            }
          }
        }
      } catch {}
      if (attempts >= maxAttempts) clearInterval(interval);
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  const goToStep = (step: WizardStep) => {
    if (animating) return;
    setStepDirection(step > currentStep ? "forward" : "back");
    setAnimating(true);
    setTimeout(() => {
      setCurrentStep(step);
      setAnimating(false);
    }, 220);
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
      if (inProgress) setActiveGenerationId(inProgress.id);
    }
  }, [generations, activeGenerationId]);

  useEffect(() => {
    if (!polledGeneration) return;
    if (polledGeneration.status === "done" && pendingStarCostRef.current > 0) {
      updateStars(getStars() - pendingStarCostRef.current);
      pendingStarCostRef.current = 0;
    }
    if (polledGeneration.status === "error" && pendingStarCostRef.current > 0) {
      pendingStarCostRef.current = 0;
      toast({
        title: "Ошибка генерации",
        description: polledGeneration.errorMessage || "Не удалось создать карточку. Звёзды не списаны.",
        variant: "destructive",
      });
    }
  }, [polledGeneration?.status]);

  const currentModel = MODELS.find((m) => m.id === selectedModel)!;
  const canGenerate = stars >= currentModel.stars;

  const buildNotesText = () => {
    const parts: string[] = [];
    if (notes.trim()) parts.push(notes.trim());
    const dims: string[] = [];
    if (height) dims.push(`высота: ${height} см`);
    if (width) dims.push(`ширина: ${width} см`);
    if (depth) dims.push(`глубина: ${depth} см`);
    if (dims.length > 0) parts.push(`Размеры: ${dims.join(", ")}`);
    return parts.join(". ");
  };

  const generateMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("image", file);
      formData.append("model", selectedModel);
      formData.append("aspectRatio", selectedAspectRatio);
      const notesText = buildNotesText();
      if (notesText) formData.append("notes", notesText);

      const response = await fetch("/api/generate", {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        const text = await response.text();
        let msg = "Ошибка";
        try { msg = JSON.parse(text)?.error || msg; } catch {}
        throw new Error(msg);
      }
      return response.json();
    },
    onSuccess: (data) => {
      pendingStarCostRef.current = currentModel.stars;
      setActiveGenerationId(data.id);
      queryClient.invalidateQueries({ queryKey: ["/api/generations"] });
    },
    onError: (err: Error) => {
      toast({ title: "Ошибка запуска", description: err.message, variant: "destructive" });
    },
  });

  const handleFileSelect = useCallback((file: File) => {
    if (!file) {
      setSelectedFile(null);
      setPreviewUrl(null);
      return;
    }
    setSelectedFile(file);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
  }, []);

  const handleGenerate = () => {
    if (!selectedFile || !canGenerate) return;
    generateMutation.mutate(selectedFile);
  };

  const handleNewGeneration = () => {
    setActiveGenerationId(null);
    setSelectedFile(null);
    setPreviewUrl(null);
    setNotes("");
    setHeight(""); setWidth(""); setDepth("");
    setCurrentStep(1);
  };

  const handleSelectHistory = (gen: Generation) => {
    setActiveGenerationId(gen.id);
    setSelectedFile(null);
    setPreviewUrl(null);
  };

  const isDone = activeGeneration?.status === "done";
  const isProcessing = activeGeneration && !["done", "error"].includes(activeGeneration.status ?? "");
  const isError = activeGeneration?.status === "error";

  const showWizard = !activeGenerationId;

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
            <Link href="/pricing">
              <button
                className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-1.5 rounded-md hover:bg-muted"
                data-testid="link-pricing"
              >
                <CreditCard className="w-3.5 h-3.5" />
                Тарифы
              </button>
            </Link>
            <Badge variant="secondary" className="text-xs hidden sm:inline-flex">
              <Zap className="w-3 h-3 mr-1" />
              GPT-4o + Nano Banana
            </Badge>
            <StarBalance stars={stars} />
          </div>
        </div>
      </header>

      {pendingPaymentLabel && (
        <div className="border-b border-amber-500/30 bg-amber-500/5">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
              {verifyingPayment ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Star className="w-4 h-4 fill-amber-500 text-amber-500" />
              )}
              <span>Платёж в обработке — звёзды будут зачислены автоматически</span>
            </div>
            <button
              className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
              data-testid="button-verify-payment"
              disabled={verifyingPayment}
              onClick={async () => {
                if (!pendingPaymentLabel) return;
                setVerifyingPayment(true);
                try {
                  const res = await fetch(`/api/payment/verify?label=${encodeURIComponent(pendingPaymentLabel)}`);
                  if (res.ok) {
                    const data = await res.json();
                    if (data.paid) {
                      const pending = localStorage.getItem("kardo_pending_payment");
                      let starsToAdd = data.stars;
                      if (!starsToAdd && pending) {
                        try { starsToAdd = JSON.parse(pending).stars; } catch {}
                      }
                      const creditedKey = `kardo_credited_${pendingPaymentLabel}`;
                      updateStars(getStars() + starsToAdd);
                      localStorage.setItem(creditedKey, "1");
                      localStorage.removeItem("kardo_pending_payment");
                      setPendingPaymentLabel(null);
                      toast({ title: `+${starsToAdd} ⭐ зачислено!`, description: "Спасибо за покупку!" });
                      return;
                    }
                    if (data.tokenExpired) {
                      toast({ title: "Проверка недоступна", description: "Обратитесь к администратору сервиса.", variant: "destructive" });
                      return;
                    }
                  }
                  toast({ title: "Платёж ещё не подтверждён", description: "Попробуйте через несколько минут." });
                } catch {
                  toast({ title: "Ошибка проверки", description: "Попробуйте позже.", variant: "destructive" });
                } finally {
                  setVerifyingPayment(false);
                }
              }}
            >
              <RefreshCw className="w-3 h-3" />
              Проверить сейчас
            </button>
          </div>
        </div>
      )}

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-5">
            {isDone && activeGeneration ? (
              <ResultView generation={activeGeneration} onNewGeneration={handleNewGeneration} />
            ) : isProcessing && activeGeneration ? (
              <ProcessingView generation={activeGeneration} />
            ) : isError && activeGeneration ? (
              <ErrorView generation={activeGeneration} onRetry={handleNewGeneration} />
            ) : showWizard ? (
              <WizardView
                currentStep={currentStep}
                stepDirection={stepDirection}
                animating={animating}
                goToStep={goToStep}
                selectedFile={selectedFile}
                previewUrl={previewUrl}
                onFileSelect={handleFileSelect}
                notes={notes}
                setNotes={setNotes}
                height={height}
                setHeight={setHeight}
                width={width}
                setWidth={setWidth}
                depth={depth}
                setDepth={setDepth}
                selectedModel={selectedModel}
                setSelectedModel={setSelectedModel}
                selectedAspectRatio={selectedAspectRatio}
                setSelectedAspectRatio={setSelectedAspectRatio}
                stars={stars}
                canGenerate={canGenerate}
                currentModel={currentModel}
                isPending={generateMutation.isPending}
                onGenerate={handleGenerate}
              />
            ) : null}
          </div>

          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm font-medium text-foreground">История</span>
              {generations.length > 0 && (
                <Badge variant="secondary" className="text-xs ml-auto">{generations.length}</Badge>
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

            <Separator />
            <Link href="/pricing">
              <button className="w-full flex items-center justify-between p-3 rounded-lg border border-border bg-card hover:border-primary/50 hover:bg-primary/3 transition-all text-sm group" data-testid="link-pricing-card">
                <div className="text-left">
                  <p className="font-medium text-foreground">Тарифы</p>
                  <p className="text-xs text-muted-foreground">Пакеты и подписки</p>
                </div>
                <CreditCard className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
              </button>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

function StepIndicator({ current, total }: { current: number; total: number }) {
  const labels = ["Фото", "Описание", "Настройки"];
  return (
    <div className="flex items-center justify-between mb-6">
      {Array.from({ length: total }, (_, i) => i + 1).map((step) => (
        <div key={step} className="flex items-center flex-1">
          <div className="flex flex-col items-center flex-1">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all duration-300 ${
              step < current ? "bg-primary text-primary-foreground"
              : step === current ? "bg-primary text-primary-foreground ring-4 ring-primary/20"
              : "bg-muted text-muted-foreground"
            }`}>
              {step < current ? (
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                </svg>
              ) : step}
            </div>
            <span className={`text-xs mt-1 font-medium transition-colors ${step === current ? "text-primary" : "text-muted-foreground"}`}>
              {labels[step - 1]}
            </span>
          </div>
          {step < total && (
            <div className={`h-0.5 flex-1 transition-colors duration-500 ${step < current ? "bg-primary" : "bg-border"}`} style={{ maxWidth: 60 }} />
          )}
        </div>
      ))}
    </div>
  );
}

function WizardView({
  currentStep, stepDirection, animating, goToStep,
  selectedFile, previewUrl, onFileSelect,
  notes, setNotes, height, setHeight, width, setWidth, depth, setDepth,
  selectedModel, setSelectedModel, selectedAspectRatio, setSelectedAspectRatio,
  stars, canGenerate, currentModel, isPending, onGenerate,
}: {
  currentStep: WizardStep;
  stepDirection: "forward" | "back";
  animating: boolean;
  goToStep: (s: WizardStep) => void;
  selectedFile: File | null;
  previewUrl: string | null;
  onFileSelect: (f: File) => void;
  notes: string;
  setNotes: (v: string) => void;
  height: string; setHeight: (v: string) => void;
  width: string; setWidth: (v: string) => void;
  depth: string; setDepth: (v: string) => void;
  selectedModel: ModelId; setSelectedModel: (m: ModelId) => void;
  selectedAspectRatio: AspectRatioId; setSelectedAspectRatio: (r: AspectRatioId) => void;
  stars: number; canGenerate: boolean;
  currentModel: typeof MODELS[number];
  isPending: boolean;
  onGenerate: () => void;
}) {
  const slideClass = animating
    ? stepDirection === "forward"
      ? "opacity-0 translate-x-4"
      : "opacity-0 -translate-x-4"
    : "opacity-100 translate-x-0";

  return (
    <Card className="p-5 sm:p-6">
      <StepIndicator current={currentStep} total={3} />

      <div className={`transition-all duration-200 ${slideClass}`}>
        {currentStep === 1 && (
          <Step1
            selectedFile={selectedFile}
            previewUrl={previewUrl}
            onFileSelect={onFileSelect}
            onNext={() => goToStep(2)}
          />
        )}
        {currentStep === 2 && (
          <Step2
            notes={notes}
            setNotes={setNotes}
            height={height}
            setHeight={setHeight}
            width={width}
            setWidth={setWidth}
            depth={depth}
            setDepth={setDepth}
            onBack={() => goToStep(1)}
            onNext={() => goToStep(3)}
          />
        )}
        {currentStep === 3 && (
          <Step3
            selectedModel={selectedModel}
            setSelectedModel={setSelectedModel}
            selectedAspectRatio={selectedAspectRatio}
            setSelectedAspectRatio={setSelectedAspectRatio}
            stars={stars}
            canGenerate={canGenerate}
            currentModel={currentModel}
            isPending={isPending}
            onBack={() => goToStep(2)}
            onGenerate={onGenerate}
          />
        )}
      </div>
    </Card>
  );
}

function Step1({
  selectedFile, previewUrl, onFileSelect, onNext,
}: {
  selectedFile: File | null;
  previewUrl: string | null;
  onFileSelect: (f: File) => void;
  onNext: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="mb-2">
        <h2 className="text-lg font-semibold text-foreground mb-1">Загрузите фото товара</h2>
        <p className="text-sm text-muted-foreground">ИИ проанализирует продукт и создаст продающий текст</p>
      </div>
      <UploadZone onFileSelect={onFileSelect} previewUrl={previewUrl} />
      {selectedFile && (
        <Button className="w-full" size="lg" onClick={onNext} data-testid="button-step1-next">
          Далее — добавить описание
          <ChevronRight className="w-4 h-4 ml-2" />
        </Button>
      )}
    </div>
  );
}

function Step2({
  notes, setNotes, height, setHeight, width, setWidth, depth, setDepth,
  onBack, onNext,
}: {
  notes: string; setNotes: (v: string) => void;
  height: string; setHeight: (v: string) => void;
  width: string; setWidth: (v: string) => void;
  depth: string; setDepth: (v: string) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const hasAnyDim = height || width || depth;
  return (
    <div className="space-y-5">
      <div className="mb-2">
        <h2 className="text-lg font-semibold text-foreground mb-1">Примечание к товару</h2>
        <p className="text-sm text-muted-foreground">Необязательно, но помогает ИИ точнее описать продукт</p>
      </div>

      <div className="space-y-2">
        <Label className="flex items-center gap-1.5 text-sm font-medium">
          <AlignLeft className="w-3.5 h-3.5 text-primary" />
          Описание / особенности товара
        </Label>
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Например: Кожаный кошелёк ручной работы, премиальная итальянская кожа, RFID-защита, 6 отсеков для карт..."
          rows={3}
          className="resize-none text-sm"
          data-testid="input-notes"
        />
      </div>

      <div className="space-y-2">
        <Label className="flex items-center gap-1.5 text-sm font-medium">
          <RulerIcon className="w-3.5 h-3.5 text-primary" />
          Размеры товара (см)
          <span className="text-muted-foreground font-normal text-xs ml-1">— необязательно</span>
        </Label>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Высота", value: height, set: setHeight, id: "input-height" },
            { label: "Ширина", value: width, set: setWidth, id: "input-width" },
            { label: "Глубина", value: depth, set: setDepth, id: "input-depth" },
          ].map(({ label, value, set, id }) => (
            <div key={label} className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">{label}</Label>
              <div className="relative">
                <Input
                  type="number"
                  min="0"
                  step="0.1"
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  placeholder="0"
                  className="pr-8 text-sm"
                  data-testid={id}
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">см</span>
              </div>
            </div>
          ))}
        </div>
        {hasAnyDim && (
          <p className="text-xs text-muted-foreground bg-muted/50 rounded-md px-3 py-2">
            Размеры будут добавлены в карточку как инфографика
          </p>
        )}
      </div>

      <div className="flex gap-3 pt-1">
        <Button variant="outline" onClick={onBack} data-testid="button-step2-back">
          <ChevronLeft className="w-4 h-4 mr-1" />
          Назад
        </Button>
        <Button className="flex-1" onClick={onNext} data-testid="button-step2-next">
          Далее — выбрать настройки
          <ChevronRight className="w-4 h-4 ml-2" />
        </Button>
      </div>
    </div>
  );
}

function Step3({
  selectedModel, setSelectedModel,
  selectedAspectRatio, setSelectedAspectRatio,
  stars, canGenerate, currentModel, isPending,
  onBack, onGenerate,
}: {
  selectedModel: ModelId; setSelectedModel: (m: ModelId) => void;
  selectedAspectRatio: AspectRatioId; setSelectedAspectRatio: (r: AspectRatioId) => void;
  stars: number; canGenerate: boolean;
  currentModel: typeof MODELS[number];
  isPending: boolean;
  onBack: () => void;
  onGenerate: () => void;
}) {
  return (
    <div className="space-y-5">
      <div className="mb-2">
        <h2 className="text-lg font-semibold text-foreground mb-1">Настройки генерации</h2>
        <p className="text-sm text-muted-foreground">Выберите модель и формат карточки</p>
      </div>

      <ModelSelector selected={selectedModel} onChange={setSelectedModel} stars={stars} />
      <AspectRatioSelector selected={selectedAspectRatio} onChange={setSelectedAspectRatio} />

      {!canGenerate && (
        <div className="text-center text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">
          Недостаточно звёзд. Нужно {currentModel.stars} ⭐, у вас {stars} ⭐
        </div>
      )}

      <div className="flex gap-3 pt-1">
        <Button variant="outline" onClick={onBack} disabled={isPending} data-testid="button-step3-back">
          <ChevronLeft className="w-4 h-4 mr-1" />
          Назад
        </Button>
        <Button
          className="flex-1"
          size="lg"
          onClick={onGenerate}
          disabled={isPending || !canGenerate}
          data-testid="button-generate"
        >
          {isPending ? (
            <>
              <div className="w-4 h-4 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin mr-2" />
              Запускаем...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 mr-2" />
              Создать карточку
              <span className="ml-2 flex items-center gap-0.5 text-xs opacity-80">
                ({currentModel.stars} <Star className="w-3 h-3 fill-current" />)
              </span>
              <ArrowRight className="w-4 h-4 ml-1" />
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

function StarBalance({ stars }: { stars: number }) {
  const isEmpty = stars === 0;
  const isLow = stars > 0 && stars <= 3;
  const gens = starsToGenerations(stars);
  const colorClass = isEmpty
    ? "bg-destructive/10 border-destructive/30 text-destructive"
    : isLow
    ? "bg-yellow-500/10 border-yellow-500/30 text-yellow-600 dark:text-yellow-400"
    : "bg-primary/10 border-primary/20 text-primary";

  return (
    <div className="relative group">
      <div
        data-testid="star-balance"
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-semibold border cursor-default ${colorClass}`}
      >
        <Star className={`w-3.5 h-3.5 ${isEmpty || isLow ? "" : "fill-current"}`} />
        <span>{stars} ⭐</span>
      </div>
      <div className="absolute right-0 top-full mt-2 z-50 opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity duration-150">
        <div className="bg-popover border border-border rounded-xl shadow-lg px-4 py-3 w-52 space-y-2.5">
          <p className="text-xs font-semibold text-foreground">Баланс звёзд</p>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Осталось звёзд</span>
              <span className="font-bold text-amber-500">{stars} ⭐</span>
            </div>
            <div className="h-px bg-border" />
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-primary" /> Pro (7⭐/кард)
              </span>
              <span className="font-semibold text-primary">{gens.pro} кард</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground flex items-center gap-1">
                <Zap className="w-3 h-3" /> Nano2 (3⭐/кард)
              </span>
              <span className="font-semibold text-foreground">{gens.nano2} кард</span>
            </div>
          </div>
          {isLow && (
            <p className="text-xs text-yellow-600 dark:text-yellow-400 font-medium pt-0.5">
              ⚠️ Звёзды заканчиваются — пополните на странице тарифов
            </p>
          )}
          {isEmpty && (
            <p className="text-xs text-destructive font-medium pt-0.5">
              Нет звёзд — перейдите к тарифам
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function ModelSelector({
  selected, onChange, stars,
}: {
  selected: ModelId; onChange: (m: ModelId) => void; stars: number;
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
                  : "border-border bg-muted/30 hover:border-primary/50"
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
                {!canAfford && <span className="text-destructive ml-1">(мало)</span>}
              </div>
              {isSelected && (
                <div className="absolute top-2.5 right-2.5 w-1.5 h-1.5 rounded-full bg-primary" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AspectRatioSelector({
  selected, onChange,
}: {
  selected: AspectRatioId; onChange: (r: AspectRatioId) => void;
}) {
  const ratio = ASPECT_RATIOS.find((r) => r.id === selected);
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">Соотношение сторон</p>
      <div className="grid grid-cols-5 gap-2">
        {ASPECT_RATIOS.map((r) => {
          const isSelected = selected === r.id;
          return (
            <button
              key={r.id}
              data-testid={`ratio-${r.id.replace(":", "x")}`}
              onClick={() => onChange(r.id)}
              title={r.marketplaces.join(", ")}
              className={`flex flex-col items-center gap-1 rounded-lg border p-2 transition-all ${
                isSelected
                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                  : "border-border bg-muted/30 hover:border-primary/50"
              }`}
            >
              <AspectPreview ratio={r.id} isSelected={isSelected} />
              <span className={`text-xs font-medium ${isSelected ? "text-primary" : "text-foreground"}`}>
                {r.label}
              </span>
            </button>
          );
        })}
      </div>
      {ratio && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/50 rounded-md px-3 py-2">
          <Target className="w-3 h-3 flex-shrink-0 text-primary" />
          <span>
            <span className="font-medium text-foreground">Рекомендуется:</span>{" "}
            {ratio.marketplaces.join(", ")}
          </span>
        </div>
      )}
    </div>
  );
}

function AspectPreview({ ratio, isSelected }: { ratio: string; isSelected: boolean }) {
  const dims: Record<string, { w: number; h: number }> = {
    "1:1": { w: 24, h: 24 },
    "3:4": { w: 18, h: 24 },
    "4:5": { w: 19, h: 24 },
    "4:3": { w: 24, h: 18 },
    "9:16": { w: 14, h: 24 },
  };
  const d = dims[ratio] ?? { w: 24, h: 24 };
  return (
    <div
      className={`rounded border-2 transition-colors ${
        isSelected ? "border-primary bg-primary/20" : "border-muted-foreground/30 bg-muted"
      }`}
      style={{ width: d.w, height: d.h }}
    />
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
        <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-3 relative">
          <Sparkles className="w-6 h-6 text-primary animate-pulse" />
          <div className="absolute inset-0 rounded-full border-2 border-primary/20 animate-ping" />
        </div>
        <h3 className="font-semibold text-foreground mb-1">Создаём карточку товара...</h3>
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
              <div className="flex-1">
                <p className={`text-sm font-medium ${active || done ? "text-foreground" : "text-muted-foreground"}`}>
                  {step.label}
                </p>
                {active && <p className="text-xs text-muted-foreground mt-0.5">{step.desc}</p>}
              </div>
            </div>
          );
        })}
      </div>

      {(generation.gptAnalysis as any)?.title && (
        <>
          <Separator />
          <div className="space-y-1.5 p-3 bg-muted/50 rounded-md">
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">GPT придумал название:</p>
            <p className="text-sm font-semibold text-foreground">"{(generation.gptAnalysis as any).title}"</p>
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
      <Button onClick={onRetry} data-testid="button-retry">Попробовать снова</Button>
    </Card>
  );
}
