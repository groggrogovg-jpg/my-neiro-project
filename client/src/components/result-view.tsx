import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import type { Generation, GptAnalysis } from "@shared/schema";
import {
  Download,
  Plus,
  CheckCircle2,
  Star,
  ArrowRight,
  Sparkles,
  Target,
  Copy,
  Check,
  ExternalLink,
  Pencil,
} from "lucide-react";

interface ResultViewProps {
  generation: Generation;
  onNewGeneration: () => void;
}

export default function ResultView({ generation, onNewGeneration }: ResultViewProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [, navigate] = useLocation();
  const analysis = generation.gptAnalysis as GptAnalysis | null;

  const copyToClipboard = async (text: string, field: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleDownload = () => {
    if (!generation.resultImageUrl) return;
    const a = document.createElement("a");
    a.href = generation.resultImageUrl;
    a.download = `kardomatik-${generation.id}.png`;
    a.target = "_blank";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-5">
      <Card className="overflow-hidden">
        <div className="p-4 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0" />
            <span className="text-sm font-semibold text-foreground">Карточка готова!</span>
            {generation.model && (
              <Badge variant="secondary" className="text-xs hidden sm:inline-flex">
                <Sparkles className="w-2.5 h-2.5 mr-1" />
                {generation.model === "nano-banana-pro" ? "Nano Banana Pro" : "Nano Banana 2"}
                {generation.aspectRatio && ` · ${generation.aspectRatio}`}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.open(generation.resultImageUrl!, "_blank")}
              data-testid="button-open"
            >
              <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
              Открыть
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleDownload}
              data-testid="button-download"
            >
              <Download className="w-3.5 h-3.5 mr-1.5" />
              Скачать
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/editor/${generation.id}`)}
              data-testid="button-edit"
            >
              <Pencil className="w-3.5 h-3.5 mr-1.5" />
              Редактировать
            </Button>
            <Button
              size="sm"
              onClick={onNewGeneration}
              data-testid="button-new-generation"
            >
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              Новая карточка
            </Button>
          </div>
        </div>

        <div className="p-4">
          <div className="rounded-lg overflow-hidden bg-muted flex items-center justify-center" style={{ minHeight: 320 }}>
            {generation.resultImageUrl ? (
              <img
                src={generation.resultImageUrl}
                alt="Готовая карточка товара"
                className="w-full h-full object-contain max-h-[520px]"
                data-testid="img-result"
              />
            ) : (
              <div className="text-center text-muted-foreground text-sm p-8">
                Изображение загружается...
              </div>
            )}
          </div>
        </div>
      </Card>

      {analysis && (
        <Card className="p-5 space-y-5">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-primary flex-shrink-0" />
            <h3 className="font-semibold text-foreground">Маркетинговый анализ GPT-4o</h3>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Название</p>
              <button
                onClick={() => copyToClipboard(analysis.title, "title")}
                className="flex items-center gap-1 text-xs text-muted-foreground px-1.5 py-0.5 rounded-sm hover:bg-muted transition-colors"
                data-testid="button-copy-title"
              >
                {copiedField === "title" ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
            <p className="text-base font-bold text-foreground" data-testid="text-title">{analysis.title}</p>
          </div>

          <Separator />

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Описание</p>
              <button
                onClick={() => copyToClipboard(analysis.description, "desc")}
                className="flex items-center gap-1 text-xs text-muted-foreground px-1.5 py-0.5 rounded-sm hover:bg-muted transition-colors"
                data-testid="button-copy-desc"
              >
                {copiedField === "desc" ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
            <p className="text-sm text-foreground leading-relaxed" data-testid="text-description">{analysis.description}</p>
          </div>

          <Separator />

          <div className="space-y-2">
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Преимущества</p>
            <div className="space-y-2">
              {analysis.benefits?.map((benefit, i) => (
                <div key={i} className="flex items-start gap-2">
                  <Star className="w-3.5 h-3.5 text-primary flex-shrink-0 mt-0.5 fill-current" />
                  <p className="text-sm text-foreground" data-testid={`text-benefit-${i}`}>{benefit}</p>
                </div>
              ))}
            </div>
          </div>

          <Separator />

          <div className="flex items-center justify-between p-3 bg-primary/5 rounded-md border border-primary/20">
            <div>
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide mb-0.5">Призыв к действию</p>
              <p className="text-sm font-semibold text-foreground" data-testid="text-cta">{analysis.callToAction}</p>
            </div>
            <ArrowRight className="w-4 h-4 text-primary flex-shrink-0" />
          </div>
        </Card>
      )}
    </div>
  );
}
