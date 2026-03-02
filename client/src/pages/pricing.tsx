import { useState } from "react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Sparkles, Check, ArrowLeft, Zap, Crown, Package } from "lucide-react";
import { PRICING_PLANS, SUBSCRIPTION_PLANS } from "@shared/schema";

const YM_WALLET = import.meta.env.VITE_YOOMONEY_WALLET || "";

function ymUrl(amount: number, label: string, comment: string) {
  if (!YM_WALLET) return null;
  const params = new URLSearchParams({
    receiver: YM_WALLET,
    "quickpay-form": "button",
    sum: String(amount),
    label,
    comment,
  });
  return `https://yoomoney.ru/quickpay/confirm.xml?${params.toString()}`;
}

type Tab = "single" | "packages" | "subscriptions";

export default function Pricing() {
  const [tab, setTab] = useState<Tab>("packages");

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-background/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center gap-4">
          <Link href="/">
            <button className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft className="w-4 h-4" />
              <span className="text-sm">Назад</span>
            </button>
          </Link>
          <div className="flex items-center gap-2 ml-2">
            <div className="w-7 h-7 rounded-md bg-primary flex items-center justify-center">
              <Sparkles className="w-3.5 h-3.5 text-primary-foreground" />
            </div>
            <span className="font-bold text-base text-foreground">КардоМатик</span>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-12">
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-2 bg-primary/10 text-primary px-3 py-1.5 rounded-full text-xs font-medium mb-4">
            <Zap className="w-3 h-3" />
            Тарифы и цены
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold text-foreground mb-3 tracking-tight">
            Выберите удобный<br />
            <span className="text-primary">формат работы</span>
          </h1>
          <p className="text-muted-foreground max-w-xl mx-auto">
            ИИ создаёт профессиональные карточки для маркетплейсов. Оплата через ЮMoney — быстро и безопасно.
          </p>
        </div>

        <div className="flex justify-center mb-10">
          <div className="inline-flex bg-muted rounded-lg p-1 gap-1">
            {(
              [
                { id: "single", label: "Поштучно", icon: Sparkles },
                { id: "packages", label: "Пакеты", icon: Package },
                { id: "subscriptions", label: "Подписка", icon: Crown },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                data-testid={`tab-${id}`}
                onClick={() => setTab(id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all ${
                  tab === id
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {tab === "single" && <SinglePricing />}
        {tab === "packages" && <PackagesPricing />}
        {tab === "subscriptions" && <SubscriptionsPricing />}

        {!YM_WALLET && (
          <div className="mt-8 p-4 bg-yellow-500/10 border border-yellow-500/30 rounded-lg text-center text-sm text-yellow-700 dark:text-yellow-400">
            Для активации оплаты через ЮMoney добавьте переменную <code className="font-mono bg-yellow-500/20 px-1 rounded">VITE_YOOMONEY_WALLET</code> с номером вашего кошелька
          </div>
        )}
      </main>
    </div>
  );
}

function PayButton({ amount, label, comment }: { amount: number; label: string; comment: string }) {
  const url = ymUrl(amount, label, comment);
  if (!url) {
    return (
      <Button className="w-full" disabled data-testid={`pay-${label}`}>
        Оплатить {amount} ₽
      </Button>
    );
  }
  return (
    <Button
      className="w-full"
      asChild
      data-testid={`pay-${label}`}
    >
      <a href={url} target="_blank" rel="noopener noreferrer">
        Оплатить через ЮMoney · {amount} ₽
      </a>
    </Button>
  );
}

function SinglePricing() {
  return (
    <div className="max-w-sm mx-auto">
      <Card className="overflow-hidden border-primary ring-1 ring-primary">
        <div className="p-6 space-y-5">
          <div>
            <div className="flex items-start justify-between mb-2">
              <h3 className="font-bold text-xl text-foreground">Одна карточка</h3>
              <Badge>Быстрый старт</Badge>
            </div>
            <p className="text-muted-foreground text-sm">Идеально для пробного заказа или единичного товара</p>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-bold text-foreground">400 ₽</span>
            <span className="text-muted-foreground text-sm">/ карточка</span>
          </div>
          <Separator />
          <ul className="space-y-2.5">
            {["1 карточка товара", "Анализ GPT-4o", "2K качество изображения", "Маркетинговый текст", "Скачивание PNG"].map((f) => (
              <li key={f} className="flex items-center gap-2.5 text-sm">
                <Check className="w-4 h-4 text-green-500 flex-shrink-0" />
                <span className="text-foreground">{f}</span>
              </li>
            ))}
          </ul>
          <PayButton amount={400} label="single-card" comment="КардоМатик: 1 карточка товара" />
        </div>
      </Card>
    </div>
  );
}

function PackagesPricing() {
  const plans = [
    { id: "start", name: "Старт", cards: 10, price: 2500, perCard: 250, highlight: true, features: ["10 карточек товара", "Анализ GPT-4o", "2K качество", "Маркетинговые тексты", "Скачивание PNG", "Экономия 37%"] },
    { id: "opt", name: "Опт", cards: 30, price: 6000, perCard: 200, highlight: false, features: ["30 карточек товара", "Анализ GPT-4o", "2K качество", "Маркетинговые тексты", "Скачивание PNG", "Экономия 50%"] },
    { id: "brand", name: "Бренд", cards: 50, price: 9000, perCard: 180, highlight: false, features: ["50 карточек товара", "Анализ GPT-4o", "2K качество", "Маркетинговые тексты", "Скачивание PNG", "Дизайн под ключ", "Экономия 55%"] },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      {plans.map((plan) => (
        <Card
          key={plan.id}
          className={`overflow-hidden transition-all ${plan.highlight ? "border-primary ring-1 ring-primary" : "border-border"}`}
          data-testid={`plan-${plan.id}`}
        >
          <div className="p-5 space-y-4">
            <div>
              <div className="flex items-start justify-between mb-1.5">
                <h3 className="font-bold text-lg text-foreground">{plan.name}</h3>
                {plan.highlight && <Badge className="text-xs">Популярный</Badge>}
              </div>
              <p className="text-muted-foreground text-xs">{plan.cards} карточек</p>
            </div>
            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-bold text-foreground">{plan.price.toLocaleString("ru")} ₽</span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">{plan.perCard} ₽/карточка</p>
            </div>
            <Separator />
            <ul className="space-y-2">
              {plan.features.map((f) => (
                <li key={f} className="flex items-center gap-2 text-xs">
                  <Check className={`w-3.5 h-3.5 flex-shrink-0 ${f.includes("Экономия") ? "text-primary" : "text-green-500"}`} />
                  <span className={`${f.includes("Экономия") ? "text-primary font-semibold" : "text-foreground"}`}>{f}</span>
                </li>
              ))}
            </ul>
            <PayButton amount={plan.price} label={`package-${plan.id}`} comment={`КардоМатик: пакет "${plan.name}" (${plan.cards} карточек)`} />
          </div>
        </Card>
      ))}
    </div>
  );
}

function SubscriptionsPricing() {
  const plans = [
    { id: "mini", name: "Мини", price: 1500, cards: 30, perCard: 50, features: ["30 карточек/мес", "Анализ GPT-4o", "2K качество", "Скачивание PNG"], highlight: false },
    { id: "standard", name: "Стандарт", price: 4000, cards: 100, perCard: 40, features: ["100 карточек/мес", "Анализ GPT-4o", "2K качество", "Скачивание PNG", "Приоритет генерации"], highlight: true },
    { id: "unlimited", name: "Безлимит", price: 9000, cards: 300, perCard: 30, features: ["до 300 карточек/мес", "Анализ GPT-4o", "2K качество", "Скачивание PNG", "Приоритет генерации", "Персональная поддержка"], highlight: false },
  ];

  return (
    <div>
      <div className="text-center mb-6">
        <Badge variant="secondary" className="text-xs">
          <Crown className="w-3 h-3 mr-1" />
          Ежемесячная подписка для селлеров
        </Badge>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {plans.map((plan) => (
          <Card
            key={plan.id}
            className={`overflow-hidden ${plan.highlight ? "border-primary ring-1 ring-primary" : "border-border"}`}
            data-testid={`sub-${plan.id}`}
          >
            <div className="p-5 space-y-4">
              <div>
                <div className="flex items-start justify-between mb-1.5">
                  <h3 className="font-bold text-lg text-foreground">{plan.name}</h3>
                  {plan.highlight && <Badge className="text-xs">Выгодный</Badge>}
                </div>
                <p className="text-muted-foreground text-xs">{plan.perCard} ₽/карточка</p>
              </div>
              <div>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-bold text-foreground">{plan.price.toLocaleString("ru")} ₽</span>
                  <span className="text-muted-foreground text-sm">/мес</span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{plan.cards} карточек в месяц</p>
              </div>
              <Separator />
              <ul className="space-y-2">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-center gap-2 text-xs">
                    <Check className="w-3.5 h-3.5 text-green-500 flex-shrink-0" />
                    <span className="text-foreground">{f}</span>
                  </li>
                ))}
              </ul>
              <PayButton amount={plan.price} label={`sub-${plan.id}`} comment={`КардоМатик: подписка "${plan.name}" (${plan.cards} карточек/мес)`} />
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
