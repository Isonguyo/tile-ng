import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { SiteHeader } from "@/components/site-header";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/lib/auth-context";
import { CATEGORIES, formatNaira, LOCATIONS } from "@/lib/categories";
import {
  Heart,
  Package,
  Wallet,
  Plus,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Store,
  Share2,
  Crown,
  AlertTriangle,
  RefreshCw,
  Pencil,
  Trash2,
  Eye,
  MousePointerClick,
  Copy as CopyIcon,
  Download,
  Briefcase,
  MessageCircle,
  ArrowRight,
  CheckCircle2,
  LockKeyhole,
  LifeBuoy,
  Pause,
  Play,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { uploadKyc } from "@/lib/storage";
import { TierBadge } from "@/components/tier-badge";
import { QRCodeSVG } from "qrcode.react";
import { useConfirmAction } from "@/components/confirm-action-provider";
import { showError } from "@/lib/user-feedback";
import { rpcUntyped } from "@/lib/waitlist-rpc";
import {
  useTileEntitlements,
  isTopAdsEntitled,
  hasVendorAnalytics,
  hasAdvancedVendorAnalytics,
  hasProOrVipEntitlement,
  hasVipEntitlement,
  type TileEntitlements,
} from "@/hooks/use-tile-entitlements";
import { TopAdUsageCard } from "@/components/top-ad-usage-card";
import { VendorAnalyticsCard } from "@/components/vendor-analytics";
import { CustomerInquiryDashboard } from "@/components/customer-inquiry-dashboard";
import { SocialSharingTools } from "@/components/social-sharing-tools";
import { SupportCenter } from "@/components/support-center";
import {
  VipAiAssistantSection,
  VipAnalyticsSection,
  VipIntegrationsSection,
  VipStaffSection,
} from "@/components/vip-merchant-tools";
import { useMerchantStaffContext } from "@/hooks/use-merchant-staff-context";
import { fromUntyped } from "@/lib/db-untyped";
import { SignedImage } from "@/components/signed-image";
import { DialogDescription } from "@/components/ui/dialog";
import { z } from "zod";
import { optimizeListingImage } from "@/lib/listing-image";

export const Route = createFileRoute("/dashboard")({
  validateSearch: z.object({ tab: z.enum(["buyer", "merchant", "artisan"]).optional() }),
  head: () => ({
    meta: [{ title: "Dashboard — Tile Marketplace" }],
    links: [
      {
        rel: "icon",
        href: "/tile-marketplace-logo.jpeg",
      },
    ],
  }),
  component: Dashboard,
});

const DASHBOARD_CARD_CLASS =
  "border-[#1b3b2a] bg-gradient-to-br from-[#10241a] to-[#0b1a13] text-slate-100 shadow-[0_18px_48px_rgba(0,0,0,0.16)] transition-[border-color,box-shadow,transform] duration-300 hover:-translate-y-0.5 hover:border-[#2c6944] hover:shadow-[0_22px_56px_rgba(0,0,0,0.24)]";

function Dashboard() {
  const { user, profile, loading, refreshProfile } = useAuth();
  const walletBalanceQuery = useQuery({
    queryKey: ["wallet-balance", user?.id],
    enabled: !!user,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("wallet_balance")
        .eq("id", user!.id)
        .single();
      if (error) throw error;
      return Number(data.wallet_balance ?? 0);
    },
  });
  const walletBalance = walletBalanceQuery.data ?? Number(profile?.wallet_balance ?? 0);
  const search = Route.useSearch();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [activeDashboardTab, setActiveDashboardTab] = useState(
    search.tab === "merchant" || search.tab === "artisan" ? search.tab : "buyer",
  );
  const [supportOpen, setSupportOpen] = useState(false);
  const [walletDepositOpen, setWalletDepositOpen] = useState(false);
  const [walletDepositAmount, setWalletDepositAmount] = useState<number | undefined>();
  const {
    data: entitlements,
    isLoading: entitlementsLoading,
    isError: entitlementsError,
    refetch: refetchEntitlements,
  } = useTileEntitlements();
  const staffContextQuery = useMerchantStaffContext(user?.id);
  const staffContext = staffContextQuery.data;
  const isMerchantStaff = staffContext?.is_staff === true && !!staffContext.owner_id;
  const workspaceOwnerId = isMerchantStaff ? staffContext.owner_id! : user?.id;
  const merchantWorkspace = profile?.is_merchant === true || isMerchantStaff;
  const isVip = hasVipEntitlement(entitlements);

  const { data: ownerWorkspaceProfile } = useQuery({
    queryKey: ["merchant-workspace-profile", workspaceOwnerId],
    enabled: !!workspaceOwnerId && isMerchantStaff,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("business_name, shop_slug, is_merchant")
        .eq("id", workspaceOwnerId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const workspaceShopSlug = isMerchantStaff ? ownerWorkspaceProfile?.shop_slug : profile?.shop_slug;

  const { data: myListings = [] } = useQuery({
    queryKey: ["my-listings", workspaceOwnerId],
    enabled: !!workspaceOwnerId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("listings")
        .select("*")
        .eq("user_id", workspaceOwnerId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: myArtisanListings = [] } = useQuery({
    queryKey: ["my-artisan-listings", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("listings")
        .select("*")
        .eq("user_id", user!.id)
        .eq("type", "service")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: artisanProfile } = useQuery({
    queryKey: ["artisan-profile", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select(
          `
        id,
        full_name,
        profession,
        is_artisan,
        is_verified,
        subscription_tier,
        avg_rating,
        review_count,
        years_experience,
        starting_price,
        profile_photo
      `,
        )
        .eq("id", user!.id)
        .maybeSingle();

      if (error) throw error;

      return data;
    },
  });

  const isArtisan = artisanProfile?.is_artisan === true;

  const { data: favorites = [] } = useQuery({
    queryKey: ["favs", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase
        .from("favorites")
        .select("listing_id, listings(*)")
        .eq("user_id", user!.id);
      return (data ?? []).map((f) => f.listings).filter(Boolean) as {
        id: string;
        title: string;
        price: number | null;
        location: string;
        type: string;
      }[];
    },
  });

  const { data: chats = [] } = useQuery({
    queryKey: ["chats", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase
        .from("chats")
        .select("id, listing_id, listings(title)")
        .or(`buyer_id.eq.${user!.id},seller_id.eq.${workspaceOwnerId ?? user!.id}`)
        .order("created_at", { ascending: false });
      return data ?? [];
    },
  });

  const overview = [
    {
      label: "Saved listings",
      value: favorites.length,
      detail: "Kept close for later",
      icon: Heart,
    },
    {
      label: "Your listings",
      value: myListings.length,
      detail: "Products and services",
      icon: Package,
    },
    {
      label: "Conversations",
      value: chats.length,
      detail: "Buyer and seller chats",
      icon: MessageSquare,
    },
  ];

  const merchantNavigation = [
    { label: "Overview", href: "#merchant-overview" },
    { label: "Listings", href: "#listings" },
    { label: "Promotions", href: "#top-ads" },
    { label: "Analytics", href: "#vip-analytics" },
    { label: "Customer Inquiries", href: "#customer-inquiries" },
    ...(entitlements?.multiple_staff_accounts === true ? [{ label: "Staff", href: "#staff" }] : []),
    ...(entitlements?.google_business_integration === true ||
    entitlements?.automated_social_posting === true
      ? [{ label: "Integrations", href: "#integrations" }]
      : []),
    ...(entitlements?.ai_sales_assistant === true
      ? [{ label: "AI Sales Assistant", href: "#ai-sales-assistant" }]
      : []),
  ];

  if (!loading && !user) {
    nav({ to: "/auth" });
    return null;
  }
  if (loading || !profile)
    return (
      <div className="min-h-screen bg-[#06120d] text-slate-100">
        <SiteHeader />
        <div className="container mx-auto flex min-h-[40vh] items-center justify-center px-4 text-sm text-slate-400">
          Preparing your Tile dashboard...
        </div>
      </div>
    );

  return (
    <div className="min-h-screen bg-[#06120d] text-slate-100">
      <SiteHeader />
      <main className="relative isolate min-h-[calc(100vh-4rem)] overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -right-32 -top-36 h-[28rem] w-[28rem] rounded-full bg-emerald-400/[0.08] blur-[110px]" />
          <div className="absolute -bottom-48 -left-32 h-[34rem] w-[34rem] rounded-full bg-emerald-700/[0.12] blur-[130px]" />
        </div>
        <div className="container relative z-10 mx-auto max-w-7xl px-4 py-7 sm:px-6 sm:py-10 lg:py-12">
          <section className="relative isolate overflow-hidden rounded-[28px] border border-[#22543a] bg-[linear-gradient(135deg,#102c20_0%,#0a1c14_58%,#0a2118_100%)] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.3)] animate-in fade-in slide-in-from-bottom-3 duration-700 motion-reduce:animate-none sm:rounded-[34px] sm:p-8 lg:p-10">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full border border-emerald-300/10 bg-emerald-300/[0.035]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-12 top-14 h-44 w-44 rounded-full bg-emerald-400/10 blur-[75px]"
            />
            <div className="relative">
              <div className="flex flex-col gap-7 lg:flex-row lg:items-start lg:justify-between">
                <div className="max-w-2xl">
                  <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-300/[0.07] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80] shadow-[0_0_10px_#4ade80]" />
                    {isArtisan
                      ? "Artisan workspace"
                      : merchantWorkspace
                        ? `${isVip ? "VIP " : ""}Seller workspace`
                        : "Your Tile dashboard"}
                  </div>
                  <h1 className="mt-4 text-3xl font-bold tracking-[-0.04em] text-white sm:text-4xl lg:text-5xl">
                    Welcome back,{" "}
                    <span className="text-[#55e995]">
                      {profile.full_name?.trim().split(/\s+/)[0] || "there"}
                    </span>
                  </h1>
                  <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300 sm:text-base sm:leading-7">
                    Your marketplace activity, conversations and business tools, all in one place.
                  </p>
                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/15 px-3 py-1.5 text-xs font-medium text-slate-200">
                      <ShieldCheck className="h-4 w-4 text-emerald-300" />
                      Account overview
                    </span>
                    <TierBadge tier={profile.subscription_tier} />
                  </div>
                </div>
                <div className="flex flex-wrap gap-3 lg:pt-6">
                  <Button
                    asChild
                    className="h-11 rounded-xl bg-[#35d879] px-5 font-bold text-[#04120a] shadow-[0_8px_28px_rgba(53,216,121,0.2)] transition-all hover:-translate-y-0.5 hover:bg-[#52e98f]"
                  >
                    <Link to="/post-ad">
                      <Plus className="mr-2 h-4 w-4 stroke-[2.5]" />
                      Post an ad
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="outline"
                    className="h-11 rounded-xl border-white/15 bg-white/[0.035] px-5 text-slate-100 hover:border-emerald-300/30 hover:bg-white/[0.08] hover:text-white"
                  >
                    <Link to="/">
                      Explore marketplace
                      <ArrowRight className="ml-2 h-4 w-4 text-emerald-300" />
                    </Link>
                  </Button>
                </div>
              </div>

              <div className="mt-8 grid gap-3 sm:grid-cols-3">
                {overview.map(({ label, value, detail, icon: Icon }) => (
                  <div
                    key={label}
                    className="flex min-w-0 items-center gap-3 rounded-2xl border border-white/[0.08] bg-[#06150e]/65 p-4 backdrop-blur-sm transition-colors hover:border-emerald-300/20 hover:bg-[#071a11]/85 sm:p-5"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-300/15 bg-emerald-300/[0.08] text-emerald-300">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-2xl font-bold tracking-tight text-white">{value}</p>
                      <p className="truncate text-sm font-semibold text-slate-200">{label}</p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">{detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <div className="mt-8 sm:mt-10">
            <Tabs
              value={activeDashboardTab}
              onValueChange={setActiveDashboardTab}
              className="w-full"
            >
              <TabsList className="flex h-auto w-full max-w-full items-center justify-start gap-1 overflow-x-auto rounded-2xl border border-[#1b3b2a] bg-[#09170f]/90 p-1.5 shadow-lg shadow-black/20 sm:w-fit [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <TabsTrigger
                  value="buyer"
                  className="shrink-0 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-400 transition-all hover:bg-white/[0.05] hover:text-white data-[state=active]:bg-[#35d879] data-[state=active]:text-[#04120a] data-[state=active]:shadow-[0_4px_16px_rgba(53,216,121,0.18)] sm:px-6"
                >
                  Buyer Hub
                </TabsTrigger>

                <TabsTrigger
                  value="merchant"
                  className="shrink-0 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-400 transition-all hover:bg-white/[0.05] hover:text-white data-[state=active]:bg-[#35d879] data-[state=active]:text-[#04120a] data-[state=active]:shadow-[0_4px_16px_rgba(53,216,121,0.18)] sm:px-6"
                >
                  Merchant Hub
                </TabsTrigger>

                <TabsTrigger
                  value="artisan"
                  className="shrink-0 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-400 transition-all hover:bg-white/[0.05] hover:text-white data-[state=active]:bg-[#35d879] data-[state=active]:text-[#04120a] data-[state=active]:shadow-[0_4px_16px_rgba(53,216,121,0.18)] sm:px-6"
                >
                  Artisan Hub
                </TabsTrigger>
              </TabsList>

              <TabsContent
                value="buyer"
                className="mt-5 space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-300 motion-reduce:animate-none sm:mt-6"
              >
                <section id="account-settings" className="space-y-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-300">Account settings</p>
                    <h2 className="mt-1 text-xl font-bold tracking-tight text-white sm:text-2xl">One Tile plan for both workspaces</h2>
                    <p className="mt-1 max-w-2xl text-sm text-slate-400">Your account subscription powers eligible features in both your Merchant Hub and Artisan Hub. Choose and manage it here.</p>
                  </div>
                  {isMerchantStaff ? (
                    <Card className={`p-5 text-sm text-slate-300 ${DASHBOARD_CARD_CLASS}`}>
                      Your Tile plan is managed by the merchant account owner. Ask the owner to make plan changes in their Account Settings.
                    </Card>
                  ) : (
                    <BillingCard
                      tier={entitlements?.tier ?? profile.subscription_tier ?? "free"}
                      until={entitlements?.active_until ?? profile.subscription_until}
                      walletBalance={walletBalance}
                      entitlements={entitlements}
                      entitlementsLoading={entitlementsLoading}
                      onFundWallet={(amount) => {
                        setWalletDepositAmount(amount);
                        setActiveDashboardTab("merchant");
                        setWalletDepositOpen(true);
                      }}
                      onSelectTab={() => setSupportOpen(true)}
                      onChange={async () => {
                        await refreshProfile();
                        await qc.invalidateQueries({ queryKey: ["tile-entitlements", user?.id] });
                        await qc.invalidateQueries({ queryKey: ["tile-top-ad-status", user?.id] });
                      }}
                    />
                  )}
                </section>
                <Card className={`p-5 sm:p-6 ${DASHBOARD_CARD_CLASS}`}>
                  <div className="mb-5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-400/10 text-rose-300">
                        <Heart className="h-5 w-5" />
                      </span>
                      <div>
                        <h3 className="font-semibold text-white">Saved for later</h3>
                        <p className="mt-0.5 text-xs text-slate-400">
                          Your favorite finds in one place
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-slate-300">
                      {favorites.length} saved
                    </span>
                  </div>
                  {favorites.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-white/10 bg-black/10 px-4 py-5 text-sm text-slate-400">
                      Tap the heart on any listing to keep it here.
                    </p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {favorites.map((f) => (
                        <Link
                          key={f.id}
                          to="/listing/$id"
                          params={{ id: f.id }}
                          className="group rounded-2xl border border-white/[0.08] bg-[#07170f]/70 p-4 transition-all hover:-translate-y-0.5 hover:border-emerald-300/30 hover:bg-[#0b2117]"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <p className="line-clamp-2 font-semibold leading-5 text-slate-100 transition-colors group-hover:text-emerald-200">
                              {f.title}
                            </p>
                            <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 transition-all group-hover:translate-x-0.5 group-hover:text-emerald-300" />
                          </div>
                          <p className="mt-3 text-sm font-bold text-emerald-300">
                            {formatNaira(f.price)}
                          </p>
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>
                <Card className={`p-5 sm:p-6 ${DASHBOARD_CARD_CLASS}`}>
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-400/10 text-sky-300">
                        <MessageSquare className="h-5 w-5" />
                      </span>
                      <div>
                        <h3 className="font-semibold text-white">Recent conversations</h3>
                        <p className="mt-0.5 text-xs text-slate-400">Pick up where you left off</p>
                      </div>
                    </div>
                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-slate-300">
                      {chats.length} chats
                    </span>
                  </div>
                  {chats.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-white/10 bg-black/10 px-4 py-5 text-sm text-slate-400">
                      When you start a conversation, it will appear here.
                    </p>
                  ) : (
                    <ul className="divide-y divide-white/[0.07]">
                      {chats.map((c) => (
                        <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                          <span className="min-w-0 truncate text-sm font-medium text-slate-200">
                            {(c.listings as { title: string } | null)?.title ?? "Chat"}
                          </span>
                          <Link
                            to="/listing/$id"
                            params={{ id: c.listing_id }}
                            className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-300 transition-colors hover:text-emerald-200"
                          >
                            Open
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </TabsContent>

              <TabsContent
                value="merchant"
                className="mt-5 space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-300 motion-reduce:animate-none sm:mt-6"
              >
                <div className="mb-1 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-300">
                      Merchant workspace
                    </p>
                    <h2 className="mt-1 text-xl font-bold tracking-tight text-white sm:text-2xl">
                      Run your business on Tile
                    </h2>
                    <p className="mt-1 text-sm text-slate-400">
                      Your storefront, listings, wallet and growth tools.
                    </p>
                  </div>
                  <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-slate-300">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${merchantWorkspace ? "bg-emerald-300" : "bg-slate-500"}`}
                    />
                    {merchantWorkspace ? "Merchant account active" : "Shop setup available"}
                  </span>
                </div>
                {merchantWorkspace && (
                  <nav
                    aria-label="Merchant workspace navigation"
                    className="flex gap-2 overflow-x-auto rounded-2xl border border-[#1b3b2a] bg-[#09170f]/80 p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
                    {merchantNavigation.map((item) => (
                      <a
                        key={item.href}
                        href={item.href}
                        className="shrink-0 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2 text-xs font-semibold text-slate-300 transition-colors hover:border-emerald-300/25 hover:bg-emerald-300/[0.06] hover:text-emerald-100 sm:px-4"
                      >
                        {item.label}
                      </a>
                    ))}
                  </nav>
                )}
                {entitlementsError && (
                  <Card className="flex flex-col gap-3 border-amber-300/20 bg-amber-300/[0.05] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm text-amber-100">
                      Plan access couldn't be checked, so premium feature availability is
                      temporarily hidden.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0 border-amber-200/20 bg-transparent text-amber-100 hover:bg-amber-300/10"
                      onClick={() => void refetchEntitlements()}
                    >
                      Try again
                    </Button>
                  </Card>
                )}
                {!profile.is_merchant &&
                  !isMerchantStaff &&
                  !staffContextQuery.isLoading &&
                  !staffContextQuery.isError && <MerchantOnboarding onDone={refreshProfile} />}
                {merchantWorkspace && workspaceShopSlug && (
                  <ShopLinkCard
                    slug={workspaceShopSlug}
                    entitlements={entitlements}
                    entitlementsLoading={entitlementsLoading}
                    onSlugChanged={refreshProfile}
                  />
                )}
                {merchantWorkspace && !isMerchantStaff && profile.is_merchant && user && (
                  <ShopManagementCard userId={user.id} onSaved={refreshProfile} />
                )}
                {entitlements?.verification_required_for_badge === true &&
                  entitlements.verified_vendor_badge !== true && (
                    <Card
                      className={
                        "flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 " +
                        DASHBOARD_CARD_CLASS
                      }
                    >
                      <div className="flex items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-300/10 text-emerald-300">
                          <ShieldCheck className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="font-semibold text-slate-100">
                            Complete verification to unlock your Verified Vendor badge.
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            Submit your verification details in the existing KYC section.
                          </p>
                        </div>
                      </div>
                      <Button
                        asChild
                        variant="outline"
                        className="shrink-0 rounded-xl border-white/15 bg-white/[0.03] text-slate-100 hover:bg-white/[0.08]"
                      >
                        <a href="#vendor-kyc">
                          Continue verification
                          <ArrowRight className="ml-2 h-4 w-4" />
                        </a>
                      </Button>
                    </Card>
                  )}
                <div className="grid gap-4 xl:grid-cols-2">
                  <TopAdUsageCard
                    userId={workspaceOwnerId ?? user!.id}
                    topAds={entitlements?.top_ads}
                    unlimitedPromotions={entitlements?.unlimited_promotions === true}
                    entitlementsLoading={entitlementsLoading}
                  />
                  <VendorAnalyticsCard
                    userId={workspaceOwnerId ?? user!.id}
                    analyticsLevel={entitlements?.analytics_level}
                    advancedAnalytics={
                      hasAdvancedVendorAnalytics(entitlements?.analytics_level) &&
                      hasProOrVipEntitlement(entitlements)
                    }
                    entitlementsLoading={entitlementsLoading || entitlementsError}
                  />
                </div>
                <div className="grid gap-4 xl:grid-cols-2">
                  <CustomerInquiryDashboard
                    userId={workspaceOwnerId ?? user!.id}
                    hasAccess={hasProOrVipEntitlement(entitlements)}
                    entitlementsLoading={entitlementsLoading || entitlementsError}
                  />
                  <SocialSharingTools
                    userId={workspaceOwnerId ?? user!.id}
                    shopSlug={workspaceShopSlug ?? ""}
                    listings={myListings.map((listing) => ({
                      id: listing.id,
                      title: listing.title,
                      status: listing.status,
                      is_prelaunch: (listing as typeof listing & { is_prelaunch?: boolean | null })
                        .is_prelaunch,
                      expires_at: listing.expires_at,
                    }))}
                    hasAccess={hasProOrVipEntitlement(entitlements)}
                    entitlementsLoading={entitlementsLoading || entitlementsError}
                  />
                </div>
                <div className="grid gap-4 lg:grid-cols-3">
                  <Card
                    id="listings"
                    className={`p-5 sm:p-6 lg:col-span-2 ${DASHBOARD_CARD_CLASS}`}
                  >
                    <div className="mb-5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-300/10 text-emerald-300">
                          <Package className="h-5 w-5" />
                        </span>
                        <div>
                          <h3 className="font-semibold text-white">Your listings</h3>
                          <p className="mt-0.5 text-xs text-slate-400">
                            Manage and track your posts
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-slate-300">
                        {myListings.length} total
                      </span>
                    </div>
                    {myListings.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-white/10 bg-black/10 px-4 py-5 text-sm text-slate-400">
                        You haven't posted anything yet. Create a listing to get discovered.
                      </p>
                    ) : (
                      <ul className="divide-y divide-white/[0.07]">
                        {myListings.map((l) => (
                          <ListingRow
                            key={l.id}
                            l={l}
                            ownerId={workspaceOwnerId ?? user!.id}
                            unlimitedPromotions={entitlements?.unlimited_promotions === true}
                            onChange={() => {
                              void qc.invalidateQueries({
                                queryKey: ["my-listings", workspaceOwnerId],
                              });
                              void qc.invalidateQueries({
                                queryKey: ["vendor-analytics", workspaceOwnerId],
                              });
                              void qc.invalidateQueries({
                                queryKey: ["customer-inquiry-dashboard", workspaceOwnerId],
                              });
                            }}
                          />
                        ))}
                      </ul>
                    )}
                  </Card>
                  <WalletCard
                    balance={walletBalance}
                    open={walletDepositOpen}
                    initialAmount={walletDepositAmount}
                    onOpenChange={(open) => {
                      setWalletDepositOpen(open);
                      if (!open) setWalletDepositAmount(undefined);
                    }}
                  />
                </div>

                {merchantWorkspace && (
                  <VipAnalyticsSection enabled={entitlements?.advanced_analytics === true} />
                )}
                {entitlements?.multiple_staff_accounts === true && (
                  <VipStaffSection enabled userId={user!.id} context={staffContext} />
                )}
                {(entitlements?.google_business_integration === true ||
                  entitlements?.automated_social_posting === true) && (
                  <VipIntegrationsSection
                    enabled={
                      entitlements.google_business_integration === true ||
                      entitlements.automated_social_posting === true
                    }
                    listings={myListings.map((listing) => ({
                      id: listing.id,
                      title: listing.title,
                      status: listing.status,
                    }))}
                    userId={workspaceOwnerId ?? user!.id}
                  />
                )}
                {entitlements?.ai_sales_assistant === true && <VipAiAssistantSection enabled />}

                {!isMerchantStaff && (
                  <Card className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between ${DASHBOARD_CARD_CLASS}`}>
                    <div>
                      <p className="font-semibold text-slate-100">One Tile plan covers both workspaces</p>
                      <p className="mt-1 text-xs text-slate-400">Your account plan applies to eligible Merchant and Artisan features.</p>
                    </div>
                    <Button type="button" variant="outline" className="shrink-0 border-white/15 bg-white/[0.03] text-slate-100 hover:bg-white/[0.08]" onClick={() => setActiveDashboardTab("buyer")}>
                      Manage in Account Settings
                    </Button>
                  </Card>
                )}

                {!isMerchantStaff && profile.is_artisan && <ArtisanProfileCard profile={profile} />}

                {!isMerchantStaff && (
                  <KycCard status={profile.kyc_status} onUpload={refreshProfile} />
                )}
              </TabsContent>

              <TabsContent
                value="artisan"
                className="mt-5 space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-300 motion-reduce:animate-none sm:mt-6"
              >
                {!isMerchantStaff && (
                  <Card className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between ${DASHBOARD_CARD_CLASS}`}>
                    <div>
                      <p className="font-semibold text-slate-100">Your Tile plan is account-wide</p>
                      <p className="mt-1 text-xs text-slate-400">The same subscription applies to eligible Artisan and Merchant features.</p>
                    </div>
                    <Button type="button" variant="outline" className="shrink-0 border-white/15 bg-white/[0.03] text-slate-100 hover:bg-white/[0.08]" onClick={() => setActiveDashboardTab("buyer")}>
                      Account Settings
                    </Button>
                  </Card>
                )}
                {!profile.is_artisan ? (
                  <Card className={`p-6 sm:p-8 ${DASHBOARD_CARD_CLASS}`}>
                    <div className="mx-auto max-w-xl py-5 text-center">
                      <Briefcase className="mx-auto h-10 w-10 text-emerald-300" />
                      <h2 className="mt-4 text-2xl font-bold text-white">Create your artisan profile</h2>
                      <p className="mt-2 text-sm leading-6 text-slate-400">
                        Add your skills, service area, experience and portfolio so customers can find you.
                      </p>
                      <Button asChild className="mt-5 rounded-xl bg-[#35d879] font-semibold text-[#04120a] hover:bg-[#52e98f]">
                        <Link to="/artisan/create">Create Artisan Profile</Link>
                      </Button>
                    </div>
                  </Card>
                ) : (
                  <>
                <Card className={`overflow-hidden p-5 sm:p-7 ${DASHBOARD_CARD_CLASS}`}>
                  <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-300">
                        Professional profile
                      </p>
                      <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                        Your artisan workspace
                      </h2>

                      <p className="mt-1 text-sm text-slate-400">
                        Manage your artisan profile and portfolio.
                      </p>
                    </div>

                    <Button
                      asChild
                      className="rounded-xl bg-[#35d879] font-semibold text-[#04120a] hover:bg-[#52e98f]"
                    >
                      <Link to="/artisans/$id" params={{ id: profile.id }}>
                        <Eye className="mr-2 h-4 w-4" />
                        View Public Profile
                      </Link>
                    </Button>
                  </div>
                </Card>

                <Card className={`p-5 sm:p-7 ${DASHBOARD_CARD_CLASS}`}>
                  <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">
                        At a glance
                      </p>
                      <h3 className="mt-1 font-semibold text-lg text-white">Artisan Profile</h3>
                    </div>

                    <Button
                      asChild
                      variant="outline"
                      className="rounded-xl border-white/15 bg-white/[0.03] text-slate-100 hover:bg-white/[0.08] hover:text-white"
                    >
                      <Link to="/artisan/edit">
                        <Pencil className="mr-2 h-4 w-4" />
                        Edit Profile
                      </Link>
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-xs font-medium text-slate-400">Profession</p>

                      <p className="mt-1 font-semibold text-slate-100">
                        {profile.profession || "Not set"}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs font-medium text-slate-400">Experience</p>

                      <p className="mt-1 font-semibold text-slate-100">
                        {profile.years_experience ?? 0} Years
                      </p>
                    </div>

                    <div>
                      <p className="text-xs font-medium text-slate-400">Starting Price</p>

                      <p className="mt-1 font-semibold text-slate-100">
                        {profile.starting_price ? formatNaira(profile.starting_price) : "Not set"}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs font-medium text-slate-400">Rating</p>

                      <p className="mt-1 font-semibold text-slate-100">
                         {(profile.avg_rating ?? 0).toFixed(1)}
                      </p>
                    </div>
                  </div>
                </Card>
                    <Card className={`p-5 sm:p-6 ${DASHBOARD_CARD_CLASS}`}>
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div>
                          <h3 className="font-semibold text-white">Your service listings</h3>
                          <p className="mt-1 text-xs text-slate-400">Edit, renew or remove services you posted.</p>
                        </div>
                        <Button asChild size="sm" variant="outline"><Link to="/post-ad">Post a service</Link></Button>
                      </div>
                      {myArtisanListings.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-white/10 bg-black/10 px-4 py-5 text-sm text-slate-400">You have not posted a service listing yet.</p>
                      ) : (
                        <ul className="divide-y divide-white/[0.07]">
                          {myArtisanListings.map((listing) => (
                            <ListingRow key={listing.id} l={listing} ownerId={user!.id} unlimitedPromotions={entitlements?.unlimited_promotions === true} onChange={() => {
                              void qc.invalidateQueries({ queryKey: ["my-artisan-listings", user?.id] });
                              void qc.invalidateQueries({ queryKey: ["my-listings", workspaceOwnerId] });
                            }} />
                          ))}
                        </ul>
                      )}
                    </Card>
                  </>
                )}
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </main>
      <Button
        type="button"
        onClick={() => setSupportOpen(true)}
        className="fixed bottom-24 right-4 z-40 h-12 rounded-full bg-primary px-4 text-primary-foreground shadow-lg md:bottom-6 md:right-6"
        aria-label="Open Tile Support"
      >
        <LifeBuoy className="mr-2 h-4 w-4" /> Support
      </Button>
      <Dialog open={supportOpen} onOpenChange={setSupportOpen}>
        <DialogContent className="max-h-[88dvh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Tile Support</DialogTitle>
            <DialogDescription>Manage your existing support tickets and messages.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <SupportPriorityCard entitlements={entitlements} entitlementsLoading={entitlementsLoading || entitlementsError} />
            <SupportCenter mode="customer" />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SupportPriorityCard({
  entitlements,
  entitlementsLoading,
}: {
  entitlements: TileEntitlements | null | undefined;
  entitlementsLoading: boolean;
}) {
  const tier = (entitlements?.tier ?? "free").toLowerCase();
  const urgent = tier === "vip";
  const priority = entitlements?.priority_support === true;
  const label = urgent
    ? "Priority Support  |  Urgent"
    : priority
      ? "Priority Support"
      : "Standard Support";

  return (
    <Card
      className={
        "flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 " +
        DASHBOARD_CARD_CLASS
      }
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-300/10 text-sky-300">
          <MessageCircle className="h-5 w-5" />
        </span>
        <div>
          <p className="font-semibold text-slate-100">
            {entitlementsLoading ? "Checking support priority..." : label}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {priority
              ? "Your support requests are placed ahead of standard requests."
              : "Create a support ticket and follow replies in your dashboard."}
          </p>
        </div>
      </div>
      <span className="w-fit rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-300">
        {entitlementsLoading ? "Checking" : (entitlements?.tier ?? "Plan status unavailable")}
      </span>
    </Card>
  );
}

function WalletCard({
  balance,
  open,
  initialAmount,
  onOpenChange,
}: {
  balance: number;
  open: boolean;
  initialAmount?: number;
  onOpenChange: (open: boolean) => void;
}) {
  const { user } = useAuth();
  const [amount, setAmount] = useState("5000");
  const [reference, setReference] = useState("");
  const [proof, setProof] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const proofInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && initialAmount != null) {
      setAmount(String(initialAmount));
      setSubmitted(false);
    }
  }, [initialAmount, open]);

  const submit = async () => {
    if (!user) return toast.error("Sign in to submit a wallet deposit.");
    const depositAmount = Number(amount);
    if (!Number.isFinite(depositAmount) || depositAmount <= 0) {
      return toast.error("Enter a valid deposit amount.");
    }
    if (!reference.trim()) return toast.error("Enter your bank transaction ID or reference.");
    if (!proof) return toast.error("Upload your payment screenshot.");
    if (!["image/png", "image/jpeg", "image/webp"].includes(proof.type)) {
      return toast.error("Only PNG, JPG or WebP images are accepted.");
    }
    if (proof.size > 5 * 1024 * 1024) return toast.error("The screenshot must be 5 MB or smaller.");

    setSubmitting(true);
    const extension = proof.type === "image/png" ? "png" : proof.type === "image/webp" ? "webp" : "jpg";
    const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from("payment-proofs")
      .upload(path, proof, { upsert: false, contentType: proof.type });
    if (uploadError) {
      setSubmitting(false);
      return showError(uploadError, "We couldn't upload your screenshot. Please try again.");
    }

    const { error } = await rpcUntyped("submit_wallet_deposit", {
      p_amount: depositAmount,
      p_reference: reference.trim(),
      p_proof_url: path,
    });
    setSubmitting(false);
    if (error) {
      const { error: cleanupError } = await supabase.storage.from("payment-proofs").remove([path]);
      if (cleanupError) showError(cleanupError, "The unused screenshot could not be cleaned up.");
      return showError(error, "We couldn't submit your deposit for verification.");
    }
    setSubmitted(true);
    setReference("");
    setProof(null);
    if (proofInputRef.current) proofInputRef.current.value = "";
  };

  return (
    <Card className="relative isolate flex h-full flex-col overflow-hidden border-[#237747]/50 bg-[linear-gradient(145deg,#123624_0%,#0a2116_55%,#091810_100%)] p-5 text-white shadow-[0_18px_48px_rgba(0,0,0,0.2)] transition-all duration-300 hover:-translate-y-0.5 hover:border-[#35d879]/60 sm:p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-12 -z-10 h-40 w-40 rounded-full bg-emerald-400/15 blur-[55px]"
      />
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-300/15 bg-emerald-300/10 text-emerald-300">
            <Wallet className="h-5 w-5" />
          </span>
          <div>
            <h3 className="font-semibold">Tile wallet</h3>
            <p className="mt-0.5 text-[11px] text-emerald-100/55">Marketplace balance</p>
          </div>
        </div>
        <span className="rounded-full border border-emerald-300/20 bg-emerald-300/[0.08] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-200">
          Ready
        </span>
      </div>
      <div className="mt-7">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100/55">
          Available balance
        </p>
        <p className="mt-2 break-all text-[clamp(1.75rem,3vw,2.25rem)] font-extrabold leading-none tracking-tight text-white">
          {formatNaira(balance)}
        </p>
      </div>
      <div className="mt-6 rounded-xl border border-white/[0.08] bg-black/[0.12] px-4 py-3">
        <p className="text-xs font-medium text-slate-200">
          A simpler way to keep your Tile activity moving.
        </p>
        <p className="mt-1 text-[11px] leading-5 text-slate-400">
          Use your balance for subscriptions and listing promotions.
        </p>
      </div>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogTrigger asChild>
          <Button className="mt-auto h-11 w-full rounded-xl bg-[#35d879] font-bold text-[#04120a] hover:bg-[#52e98f] sm:mt-6">
            Add funds
            <Plus className="ml-2 h-4 w-4" />
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto border-[#234633] bg-[#0b1d14] p-0 text-slate-100 shadow-[0_28px_100px_rgba(0,0,0,0.65)]">
          <div className="space-y-5 p-5 text-slate-100 sm:p-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Fund your Tile Wallet</p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-white">{formatNaira(Number(amount))}</p>
              <Input
                type="number"
                min="1"
                step="1"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="mt-3 border-white/10 bg-[#07170f] text-white focus-visible:ring-emerald-400"
                aria-label="Deposit amount in NGN"
              />
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[1000, 5000, 10000, 25000].map((value) => (
                  <Button key={value} type="button" size="sm" variant="outline" onClick={() => setAmount(String(value))}>
                    {formatNaira(value)}
                  </Button>
                ))}
              </div>
            </div>
            <p className="text-sm leading-6 text-slate-400">
              Transfer the exact amount to the verified PalmPay account below. Your wallet is not credited until an admin confirms receipt.
            </p>
            <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#07170f] p-4">
              <Row label="Bank" value="PalmPay" />
              <Row label="Account name" value="FAITH ALI EMMANUEL" />
              <Row label="Account number" value="8937914415" copyable />
              <Row label="Amount" value={formatNaira(Number(amount))} copyable />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wallet-bank-reference">Bank transaction ID / reference *</Label>
              <Input
                id="wallet-bank-reference"
                value={reference}
                maxLength={100}
                required
                onChange={(event) => setReference(event.target.value)}
              />
              <Label htmlFor="wallet-payment-proof">Payment screenshot (PNG/JPEG/WEBP, max 5MB) *</Label>
              <Input
                id="wallet-payment-proof"
                ref={proofInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => setProof(event.target.files?.[0] ?? null)}
              />
            </div>
            {submitted && (
              <p role="status" className="rounded-xl border border-emerald-300/20 bg-emerald-300/[0.06] p-3 text-sm text-emerald-100">
                Deposit submitted for verification. Your wallet will be credited within a maximum of 24 hours once confirmed by admin.
              </p>
            )}
            <Button onClick={submit} disabled={submitting} className="h-11 w-full rounded-xl bg-[#35d879] font-bold text-[#04120a] hover:bg-[#52e98f]">
              {submitting ? "Submitting deposit…" : submitted ? "Submit another deposit" : "Submit deposit for verification"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function Row({ label, value, copyable }: { label: string; value: string; copyable?: boolean }) {
  const copyValue = async () => {
    try {
      await navigator.clipboard.writeText(value.replace(/[^\d.]/g, ""));
      toast.success(`${label} copied to clipboard.`);
    } catch (error) {
      showError(error, "We couldn't copy that value. Please try again.");
    }
  };

  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{label}</p>
        <p className="mt-1 font-semibold text-slate-100">{value}</p>
      </div>
      {copyable && (
        <Button
          size="sm"
          variant="outline"
          className="shrink-0 rounded-lg border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.08] hover:text-white"
          onClick={copyValue}
        >
          <CopyIcon className="mr-1 h-3 w-3" />
          Copy
        </Button>
      )}
    </div>
  );
}

function KycCard({ status, onUpload }: { status: string; onUpload: () => void }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);

  const handle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setBusy(true);
    try {
      const path = await uploadKyc(user.id, file);
      await supabase
        .from("profiles")
        .update({ kyc_status: "pending", kyc_doc_url: path })
        .eq("id", user.id);
      toast.success("KYC submitted  -  awaiting review");
      onUpload();
    } catch (err) {
      showError(err, "We couldn't upload your verification document. Please try again.");
    }
    setBusy(false);
  };

  return (
    <Card className={`p-5 sm:p-6 ${DASHBOARD_CARD_CLASS}`}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-300/10 text-emerald-300">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-white">Identity verification</h3>
            <Badge className="capitalize border border-white/10 bg-white/[0.06] text-slate-200 hover:bg-white/[0.06]">
              {status}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Keep your account trusted with a verified identity.
          </p>
        </div>
      </div>
      {status === "verified" ? (
        <p className="mt-4 rounded-xl border border-emerald-300/15 bg-emerald-300/[0.06] px-4 py-3 text-sm font-medium text-emerald-200">
          Your identity is verified. Thanks for helping keep Tile safe.
        </p>
      ) : (
        <label className="mt-4 inline-flex">
          <input
            type="file"
            accept="image/*,.pdf"
            className="hidden"
            onChange={handle}
            disabled={busy}
          />
          <Button
            asChild
            variant="outline"
            className="rounded-xl border-white/15 bg-white/[0.03] text-slate-100 hover:bg-white/[0.08] hover:text-white"
          >
            <span>{busy ? "Uploading..." : "Upload government ID"}</span>
          </Button>
        </label>
      )}
    </Card>
  );
}

function MerchantOnboarding({ onDone }: { onDone: () => void | Promise<void> }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    business_name: "",
    state: "",
    bio: "",
    whatsapp: "",
    bank_name: "",
    bank_account: "",
    bank_account_name: "",
  });

  const submit = async () => {
    if (!user) return toast.error("Sign in before creating your shop.");
    const businessName = form.business_name.trim();
    if (!businessName) return toast.error("Enter a business name to create your shop.");

    setBusy(true);
    try {
      const { data: slug, error: slugError } = await supabase.rpc("gen_shop_slug", {
        _name: businessName,
      });
      if (slugError) throw slugError;
      if (typeof slug !== "string" || !slug.trim()) {
        throw new Error("A shop URL could not be generated. Please try a different business name.");
      }

      const { data: updatedProfile, error } = await supabase
        .from("profiles")
        .update({
          ...form,
          business_name: businessName,
          is_merchant: true,
          shop_slug: slug,
        })
        .eq("id", user.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!updatedProfile) {
        throw new Error("Your profile could not be updated. Sign in again and retry.");
      }

      toast.success(
        "Shop created as a draft. Review the details in Merchant Hub, then choose Submit for Review.",
      );
      setOpen(false);
      await onDone();
    } catch (error) {
      showError(error, "We couldn't create your shop. Please check your details and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-emerald-300/20 bg-[linear-gradient(135deg,#10281c,#0b1b13)] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.16)] sm:p-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h3 className="flex items-center gap-2 font-semibold text-white">
            <Store className="h-5 w-5 text-emerald-300" /> Open your personal shop
          </h3>
          <p className="mt-1 text-sm text-slate-400">
            Create a shareable shop URL, showcase your listings and connect with buyers.
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button className="w-full shrink-0 rounded-xl bg-[#35d879] font-bold text-[#04120a] hover:bg-[#52e98f] sm:w-auto">
              Become a merchant
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Merchant onboarding</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label>Business name *</Label>
                <Input
                  required
                  value={form.business_name}
                  onChange={(e) => setForm({ ...form, business_name: e.target.value })}
                />
              </div>
              <div>
                <Label>State</Label>
                <Select value={form.state} onValueChange={(v) => setForm({ ...form, state: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Pick a state" />
                  </SelectTrigger>
                  <SelectContent>
                    {LOCATIONS.map((l) => (
                      <SelectItem key={l} value={l}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Bio</Label>
                <Textarea
                  rows={3}
                  value={form.bio}
                  onChange={(e) => setForm({ ...form, bio: e.target.value })}
                />
              </div>
              <div>
                <Label>WhatsApp number</Label>
                <Input
                  value={form.whatsapp}
                  onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                  placeholder="+234..."
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label>Bank name</Label>
                  <Input
                    value={form.bank_name}
                    onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Account #</Label>
                  <Input
                    value={form.bank_account}
                    onChange={(e) => setForm({ ...form, bank_account: e.target.value })}
                  />
                </div>
              </div>
              <div>
                  <Label>Account holder name</Label>
                <Input
                  value={form.bank_account_name}
                  onChange={(e) => setForm({ ...form, bank_account_name: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button disabled={busy} onClick={submit} className="bg-accent text-accent-foreground">
                {busy ? "Creating Draft..." : "Create Shop Draft"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Card>
  );
}

function ShopLinkCard({
  slug,
  entitlements,
  entitlementsLoading,
  onSlugChanged,
}: {
  slug: string;
  entitlements: TileEntitlements | null | undefined;
  entitlementsLoading: boolean;
  onSlugChanged: () => void | Promise<void>;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [origin, setOrigin] = useState("");
  const [currentSlug, setCurrentSlug] = useState(slug);
  const [customSlug, setCustomSlug] = useState(slug);
  const [savingSlug, setSavingSlug] = useState(false);
  const qrRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    setCurrentSlug(slug);
    setCustomSlug(slug);
  }, [slug]);

  const url = origin + "/shop/" + currentSlug;
  const canUseCustomSlug = entitlements?.custom_shop_url === true;
  const hasQrEntitlement = entitlements?.qr_code === true;

  const saveCustomSlug = async () => {
    if (!user || !customSlug.trim()) {
      toast.error("Enter a shop URL first.");
      return;
    }
    setSavingSlug(true);
    try {
      const availability = await rpcUntyped("can_use_custom_shop");
      if (availability.error) {
        showError(availability.error, "We couldn't check custom shop access. Please try again.");
        return;
      }
      const allowed =
        availability.data === true ||
        (availability.data &&
          typeof availability.data === "object" &&
          ((availability.data as Record<string, unknown>).allowed === true ||
            (availability.data as Record<string, unknown>).can_use_custom_shop === true));
      if (!allowed) {
        toast.error("A custom shop URL is available with an eligible Tile plan.");
        return;
      }

      const { data, error } = await rpcUntyped("set_custom_shop_slug", {
        _slug: customSlug.trim(),
      });
      if (error) {
        showError(error, "We couldn't update your shop URL. Check the slug and try again.");
        return;
      }
      const response = Array.isArray(data) ? data[0] : data;
      const savedSlug =
        typeof response === "string"
          ? response
          : response &&
              typeof response === "object" &&
              typeof (response as Record<string, unknown>).shop_slug === "string"
            ? ((response as Record<string, unknown>).shop_slug as string)
            : customSlug.trim();
      setCurrentSlug(savedSlug);
      setCustomSlug(savedSlug);
      toast.success("Custom shop URL updated.");
      await Promise.all([
        Promise.resolve(onSlugChanged()),
        qc.invalidateQueries({ queryKey: ["tile-entitlements", user.id] }),
        qc.invalidateQueries({ queryKey: ["shop", slug] }),
        qc.invalidateQueries({ queryKey: ["shop", savedSlug] }),
      ]);
    } catch (error) {
      showError(error, "We couldn't update your shop URL. Please try again.");
    } finally {
      setSavingSlug(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Your shop link has been copied.");
    } catch (error) {
      showError(error, "We couldn't copy your shop link. Please try again.");
    }
  };
  const downloadQr = () => {
    if (!qrRef.current) return;
    try {
      const svg = new XMLSerializer().serializeToString(qrRef.current);
      const file = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      const objectUrl = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `tile-shop-${slug}.svg`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      toast.success("Your shop QR code has been downloaded.");
    } catch (error) {
      showError(error, "We couldn't download your shop QR code. Please try again.");
    }
  };

  return (
    <Card className={`relative isolate overflow-hidden p-0 ${DASHBOARD_CARD_CLASS}`}>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-16 -top-24 h-64 w-64 rounded-full bg-emerald-400/[0.08] blur-[90px]"
      />
      <div className="relative grid lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="p-5 sm:p-7 lg:p-8">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-300/15 bg-emerald-300/[0.08] text-emerald-300">
              <Store className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-white">Your storefront</h3>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/20 bg-emerald-300/[0.07] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                  Live
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                A shareable home for your business on Tile
              </p>
            </div>
          </div>

          <div className="mt-7 max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
              Your public shop link
            </p>
            <div className="mt-2 rounded-xl border border-white/[0.08] bg-[#07170f]/75 px-4 py-3">
              <code className="block break-all text-sm font-medium leading-6 text-emerald-200">
                {url}
              </code>
            </div>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <Button
                onClick={copy}
                variant="outline"
                className="h-10 rounded-xl border-white/15 bg-white/[0.03] text-slate-100 hover:border-emerald-300/25 hover:bg-white/[0.07] hover:text-white"
              >
                <CopyIcon className="mr-2 h-4 w-4" />
                Copy shop link
              </Button>
              <Button
                asChild
                className="h-10 rounded-xl bg-[#35d879] font-semibold text-[#04120a] hover:bg-[#52e98f]"
              >
                <Link to="/shop/$slug" params={{ slug: currentSlug }}>
                  Visit storefront
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>

          <div
            id="shop-url"
            className="mt-6 max-w-xl rounded-xl border border-white/[0.08] bg-[#07170f]/60 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-200">Custom Shop URL</p>
                <p className="mt-1 text-xs text-slate-500">
                  {entitlementsLoading
                    ? "Checking your plan access..."
                    : canUseCustomSlug
                      ? "Choose a short, memorable URL for your storefront."
                      : "Available with Lite and above."}
                </p>
              </div>
              {!canUseCustomSlug && !entitlementsLoading && (
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="border-white/15 bg-transparent text-slate-200 hover:bg-white/[0.06]"
                >
                  <a href="#billing">View plans</a>
                </Button>
              )}
            </div>
            {canUseCustomSlug && (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <div className="flex min-w-0 flex-1 items-center rounded-xl border border-white/10 bg-black/15 px-3">
                  <span className="shrink-0 text-xs text-slate-500">{origin}/shop/</span>
                  <Input
                    value={customSlug}
                    onChange={(event) => setCustomSlug(event.target.value)}
                    aria-label="Custom shop URL slug"
                    className="h-10 min-w-0 border-0 bg-transparent px-1 text-sm text-emerald-100 shadow-none focus-visible:ring-0"
                  />
                </div>
                <Button
                  onClick={saveCustomSlug}
                  disabled={savingSlug || customSlug.trim() === currentSlug}
                  className="h-10 shrink-0 rounded-xl bg-[#35d879] px-4 font-semibold text-[#04120a] hover:bg-[#52e98f]"
                >
                  {savingSlug ? "Saving..." : "Save URL"}
                </Button>
              </div>
            )}
          </div>
        </div>

        <aside
          id="shop-qr"
          className="border-t border-white/[0.07] bg-[#07170f]/55 p-5 sm:p-7 lg:border-l lg:border-t-0"
        >
          {entitlementsLoading ? (
            <div className="mx-auto flex min-h-[280px] max-w-[240px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-black/10 p-5 text-center text-sm text-slate-400">
              Checking shop QR access...
            </div>
          ) : hasQrEntitlement ? (
            <div className="mx-auto max-w-[240px]">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-white">Shop QR code</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Scan to open your shop</p>
                </div>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-emerald-300">
                  <Share2 className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-4 rounded-[22px] border border-white/10 bg-white/[0.04] p-3 shadow-[0_16px_40px_rgba(0,0,0,0.22)]">
                <div className="flex items-center justify-center rounded-2xl bg-[#f8faf9] p-3">
                  <QRCodeSVG
                    ref={qrRef}
                    value={url}
                    size={168}
                    level="H"
                    marginSize={4}
                    bgColor="#f8faf9"
                    fgColor="#07170f"
                    title={"QR code for Tile shop " + currentSlug}
                  />
                </div>
                <p className="mt-3 text-center text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                  Tile  |  {currentSlug}
                </p>
              </div>
              <Button
                onClick={downloadQr}
                variant="outline"
                className="mt-3 h-10 w-full rounded-xl border-white/15 bg-transparent text-xs font-semibold text-slate-200 hover:border-emerald-300/25 hover:bg-white/[0.06] hover:text-white"
              >
                <Download className="mr-2 h-4 w-4 text-emerald-300" />
                Download QR code
              </Button>
            </div>
          ) : (
            <div className="mx-auto flex min-h-[280px] max-w-[240px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-black/10 p-5 text-center">
              <LockKeyhole className="h-7 w-7 text-slate-500" />
              <p className="mt-3 text-sm font-semibold text-slate-200">Shop QR code</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                QR codes are available with an eligible Tile plan.
              </p>
              {!entitlementsLoading && (
                <Button
                  asChild
                  size="sm"
                  className="mt-4 rounded-lg bg-[#35d879] text-[#04120a] hover:bg-[#52e98f]"
                >
                  <a href="#billing">View plans</a>
                </Button>
              )}
            </div>
          )}
        </aside>
      </div>
    </Card>
  );
}

type MerchantShopProfile = {
  business_name: string | null;
  shop_slug: string | null;
  bio: string | null;
  state: string | null;
  lga: string | null;
  phone: string | null;
  whatsapp: string | null;
  shop_logo_url: string | null;
  shop_cover_url: string | null;
  shop_status: string | null;
  shop_rejection_reason: string | null;
};

function ShopManagementCard({ userId, onSaved }: { userId: string; onSaved: () => void | Promise<void> }) {
  const qc = useQueryClient();
  const { user: authUser } = useAuth();
  const { data: shop, isLoading } = useQuery({
    queryKey: ["merchant-shop-profile", userId],
    queryFn: async () => {
      const { data, error } = await fromUntyped("profiles").select("business_name,shop_slug,bio,state,lga,phone,whatsapp,shop_logo_url,shop_cover_url,shop_status,shop_rejection_reason").eq("id", userId).single();
      if (error) throw error;
      return data as MerchantShopProfile;
    },
  });
  const [form, setForm] = useState({ business_name: "", shop_slug: "", bio: "", state: "", lga: "", phone: "", whatsapp: "" });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [logoPath, setLogoPath] = useState<string | null>(null);
  const [coverPath, setCoverPath] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [removeCover, setRemoveCover] = useState(false);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submissionInFlight = useRef(false);
  const { data: inventory = [] } = useQuery({
    queryKey: ["merchant-shop-listings", userId],
    queryFn: async () => {
      const { data, error } = await fromUntyped("listings").select("id,title,status,rejection_reason,shop_pinned_at,expires_at").eq("user_id", userId).eq("type", "goods").order("created_at", { ascending: false });
      if (error) throw error;
      return ((data ?? []) as Array<{ id: string; title: string; status: string; rejection_reason: string | null; shop_pinned_at: string | null; expires_at: string | null }>).sort((a, b) => {
        const pinOrder = Number(!!b.shop_pinned_at) - Number(!!a.shop_pinned_at);
        if (pinOrder) return pinOrder;
        if (a.shop_pinned_at && b.shop_pinned_at) return b.shop_pinned_at.localeCompare(a.shop_pinned_at);
        return 0;
      });
    },
  });

  useEffect(() => {
    if (!shop) return;
    setForm({ business_name: shop.business_name ?? "", shop_slug: shop.shop_slug ?? "", bio: shop.bio ?? "", state: shop.state ?? "", lga: shop.lga ?? "", phone: shop.phone ?? "", whatsapp: shop.whatsapp ?? "" });
    setLogoPath(shop.shop_logo_url);
    setCoverPath(shop.shop_cover_url);
  }, [shop]);
  useEffect(() => {
    const logo = logoFile ? URL.createObjectURL(logoFile) : null;
    const cover = coverFile ? URL.createObjectURL(coverFile) : null;
    setLogoPreview(logo);
    setCoverPreview(cover);
    return () => { if (logo) URL.revokeObjectURL(logo); if (cover) URL.revokeObjectURL(cover); };
  }, [logoFile, coverFile]);

  const chooseImage = (kind: "logo" | "cover", file?: File) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) return toast.error("Choose a JPEG, PNG, WebP or AVIF image.");
    if (file.size > 10 * 1024 * 1024) return toast.error("Shop images must be 10 MB or smaller.");
    if (kind === "logo") { setLogoFile(file); setRemoveLogo(false); } else { setCoverFile(file); setRemoveCover(false); }
  };

  const uploadShopImage = async (file: File, kind: "logo" | "cover") => {
    const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const path = `${userId}/shop/${kind}/${crypto.randomUUID()}.${extension}`;
    const { error } = await supabase.storage.from("listings").upload(path, file, { upsert: false, contentType: file.type });
    if (error) throw error;
    return path;
  };

  const save = async () => {
    if (!form.business_name.trim()) { toast.error("Enter a business name before saving or submitting your shop."); return false; }
    const slug = form.shop_slug.trim().toLowerCase();
    if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) { toast.error("Enter a shop URL using lowercase letters and numbers, with single hyphens between words."); return false; }
    setBusy(true);
    try {
      let nextLogo = removeLogo ? null : logoPath;
      let nextCover = removeCover ? null : coverPath;
      if (logoFile) nextLogo = await uploadShopImage(logoFile, "logo");
      if (coverFile) nextCover = await uploadShopImage(coverFile, "cover");
      const { data: updatedShop, error } = await fromUntyped("profiles").update({ business_name: form.business_name.trim(), shop_slug: slug, bio: form.bio.trim() || null, state: form.state.trim() || null, lga: form.lga.trim() || null, phone: form.phone.trim() || null, whatsapp: form.whatsapp.trim() || null, shop_logo_url: nextLogo, shop_cover_url: nextCover }).eq("id", userId).select("id").maybeSingle();
      if (error) throw error;
      if (!updatedShop) throw new Error("Your shop details were not saved. Sign in as the shop owner and try again.");
      setLogoPath(nextLogo); setCoverPath(nextCover); setLogoFile(null); setCoverFile(null); setRemoveLogo(false); setRemoveCover(false);
      await Promise.all([Promise.resolve(onSaved()), qc.invalidateQueries({ queryKey: ["merchant-shop-profile", userId] }), qc.invalidateQueries({ queryKey: ["shop", slug] }), qc.invalidateQueries({ queryKey: ["shop", shop?.shop_slug] })]);
      toast.success("Shop details saved.");
      return true;
    } catch (error) { showError(error, "We couldn't save your shop details. Please try again."); return false; }
    finally { setBusy(false); }
  };

  const submitForReview = async () => {
    const currentStatus = shop?.shop_status ?? "draft";
    if (submissionInFlight.current || !["draft", "rejected"].includes(currentStatus)) return;
    submissionInFlight.current = true;
    setSubmitting(true);

    try {
      if (!authUser || authUser.id !== userId) {
        throw new Error("Sign in as the shop owner to submit this shop for review.");
      }
      const { data: { user: sessionUser }, error: sessionError } = await supabase.auth.getUser();
      if (sessionError) throw sessionError;
      if (!sessionUser || sessionUser.id !== userId) {
        throw new Error("Your shop owner session could not be confirmed. Sign in again and retry.");
      }

      if (!(await save())) return;

      const { error } = await rpcUntyped("submit_shop_for_review");
      if (error) throw error;

      toast.success("Your shop was submitted for review. Its status will show Pending Review while Tile Admin reviews it.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["merchant-shop-profile", userId] }),
        qc.invalidateQueries({ queryKey: ["shop", form.shop_slug] }),
        Promise.resolve(onSaved()),
      ]);
    } catch (error) {
      showError(error, "We couldn't submit your shop for review. Check the business name and shop URL, then try again.");
    } finally {
      submissionInFlight.current = false;
      setSubmitting(false);
    }
  };

  if (isLoading) return <Card className={`p-5 ${DASHBOARD_CARD_CLASS}`}>Loading shop details...</Card>;
  const shopStatus = shop?.shop_status ?? "draft";
  const canSubmitForReview = shopStatus === "draft" || shopStatus === "rejected";
  const statusLabel = shopStatus === "pending" ? "Pending Review" : shopStatus.replace(/^./, (s) => s.toUpperCase());
  const uploadField = (kind: "logo" | "cover", label: string, src: string | null, preview: string | null, remove: () => void) => (
    <div className="space-y-2 rounded-xl border border-white/10 p-3">
      <Label className="text-slate-200">{label}</Label>
      <div className="h-28 overflow-hidden rounded-lg bg-black/20">
        {preview ? <img src={preview} alt={`${label} preview`} className="h-full w-full object-cover" /> : src ? <SignedImage path={src} alt={label} className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-xs text-slate-500">No image uploaded</div>}
      </div>
      <div className="flex flex-wrap gap-2">
        <label className="cursor-pointer rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-white/5">{kind === "logo" ? "Upload Shop Image" : "Upload Cover Image"}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(event) => { chooseImage(kind, event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
        {(src || preview) && <Button type="button" size="sm" variant="ghost" onClick={remove}>Remove</Button>}
      </div>
    </div>
  );

  return (
    <Card className={`space-y-5 p-5 sm:p-6 ${DASHBOARD_CARD_CLASS}`}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold text-white">Shop management</h3><p className="mt-1 text-sm text-slate-400">Update your storefront and manage product review status.</p></div><Badge variant="outline" className="capitalize">{statusLabel}</Badge></div>
      {shopStatus === "draft" && <p className="rounded-lg border border-amber-300/20 bg-amber-300/[0.05] p-3 text-sm text-amber-100">Your shop is a draft and is private. Complete the required details below, save them, and submit the shop for review when you are ready.</p>}
      {shopStatus === "pending" && <p role="status" className="rounded-lg border border-sky-300/20 bg-sky-300/[0.05] p-3 text-sm text-sky-100">Your shop has been submitted and is awaiting admin review. You cannot submit it again while review is in progress.</p>}
      {shopStatus === "approved" && <p role="status" className="rounded-lg border border-emerald-300/20 bg-emerald-300/[0.05] p-3 text-sm text-emerald-100">Your shop is approved. Changes are saved through the existing shop moderation rules.</p>}
      {shopStatus === "rejected" && <p className="rounded-lg border border-red-400/20 bg-red-400/5 p-3 text-sm text-red-200">Your shop was not approved. Update the details below and submit it again for review.</p>}
      {shopStatus === "flagged" && <p className="rounded-lg border border-amber-300/20 bg-amber-300/[0.05] p-3 text-sm text-amber-100">Your shop has been flagged for admin follow-up. Check the review feedback below or contact Tile Support for help.</p>}
      {(shopStatus === "rejected" || shopStatus === "flagged") && shop?.shop_rejection_reason && <p className="rounded-lg border border-red-400/20 bg-red-400/5 p-3 text-sm text-red-200">Review feedback: {shop.shop_rejection_reason}</p>}
      <div className="grid gap-3 md:grid-cols-2">{uploadField("logo", "Shop image", logoPath, logoPreview, () => { setLogoFile(null); setLogoPath(null); setRemoveLogo(true); })}{uploadField("cover", "Cover image", coverPath, coverPreview, () => { setCoverFile(null); setCoverPath(null); setRemoveCover(true); })}</div>
      <div className="grid gap-3 md:grid-cols-2">
        <div><Label>Business name *</Label><Input required aria-required="true" value={form.business_name} onChange={(e) => setForm({ ...form, business_name: e.target.value })} /></div>
        <div><Label>Shop URL *</Label><div className="flex items-center gap-2"><span className="text-xs text-slate-500">/shop/</span><Input required aria-required="true" value={form.shop_slug} onChange={(e) => setForm({ ...form, shop_slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} /></div></div>
        <div><Label>State</Label><Input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} /></div>
        <div><Label>LGA</Label><Input value={form.lga} onChange={(e) => setForm({ ...form, lga: e.target.value })} /></div>
        <div><Label>Contact phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        <div><Label>WhatsApp number</Label><Input value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} /></div>
        <div className="md:col-span-2"><Label>Business description</Label><Textarea rows={4} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} /></div>
      </div>
      <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy || submitting} onClick={() => void save()}>{busy ? "Saving..." : "Save Shop Details"}</Button><Button asChild type="button" variant="outline"><Link to="/post-ad">Upload Product</Link></Button>{canSubmitForReview && <Button type="button" variant="outline" disabled={busy || submitting} onClick={() => void submitForReview()}>{submitting ? "Submitting..." : shopStatus === "rejected" ? "Save Changes and Resubmit" : "Submit for Review"}</Button>}</div>
      <div className="space-y-3 border-t border-white/10 pt-4"><div className="flex items-center justify-between gap-3"><h4 className="font-semibold text-slate-100">Shop products</h4><span className="text-xs text-slate-400">{inventory.length} products</span></div>{inventory.length === 0 ? <p className="text-sm text-slate-400">Your existing and new product ads will appear here automatically.</p> : inventory.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-3"><div className="min-w-0"><p className="truncate text-sm font-medium text-white">{item.title}</p><Badge variant="outline" className="mt-1 capitalize">{item.status === "pending" ? "Pending Review" : item.status}</Badge>{item.status === "rejected" && item.rejection_reason && <p className="mt-1 text-xs text-red-200">{item.rejection_reason}</p>}</div>{item.status === "approved" && (!item.expires_at || new Date(item.expires_at).getTime() > Date.now()) && <Button size="sm" variant="outline" onClick={async () => { const { error } = await rpcUntyped("set_shop_listing_pin", { _listing_id: item.id, _pin: !item.shop_pinned_at }); if (error) return showError(error, "We couldn't update the shop pin."); toast.success(item.shop_pinned_at ? "Product unpinned" : "Product pinned"); await qc.invalidateQueries({ queryKey: ["merchant-shop-listings", userId] }); await qc.invalidateQueries({ queryKey: ["shop-listings", userId] }); }}>{item.shop_pinned_at ? "Unpin" : "Pin to shop"}</Button>}</div>)}</div>
    </Card>
  );
}

const PLANS: { tier: "lite" | "pro" | "vip"; price: number; perks: string[] }[] = [
  {
    tier: "lite",
    price: 5000,
    perks: [
      "Verified Vendor Badge",
      "Custom Shop URL",
      "QR Code For Shop",
      "1 Promoted Listing Every 7 Days",
      "Basic Analytics",
      "Priority Support",
    ],
  },
  {
    tier: "pro",
    price: 15000,
    perks: [
      "Everything in Lite",
      "5 Top Ad placements per 30-day billing period",
      "Homepage Priority",
      "Featured Vendor placement",
      "Product Performance Analytics",
      "Customer Inquiry Dashboard",
      "Social Sharing Tools",
      "Up to 50 products and 20 services",
    ],
  },
  {
    tier: "vip",
    price: 40000,
    perks: [
      "Everything in Pro",
      "Unlimited Listings",
      "Unlimited Promotions",
      "Homepage Featured Placement",
      "Multiple Staff Accounts",
      "Advanced Analytics",
      "Google Business Integration",
      "Automated Social Posting",
      "AI Sales Assistant",
    ],
  },
];

function BillingCard({
  tier,
  until,
  walletBalance,
  entitlements,
  entitlementsLoading,
  onFundWallet,
  onSelectTab,
  onChange,
}: {
  tier: string;
  until?: string | null;
  walletBalance: number;
  entitlements: TileEntitlements | null | undefined;
  entitlementsLoading: boolean;
  onFundWallet: (shortfall: number) => void;
  onSelectTab: () => void;
  onChange: () => void | Promise<void>;
}) {
  const [selected, setSelected] = useState<"lite" | "pro" | "vip" | null>(null);
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const qc = useQueryClient();
  const confirm = useConfirmAction();
  const paidActive = tier !== "free" && (!until || new Date(until) > new Date());
  const { data: storedPlans = [] } = useQuery({
    queryKey: ["subscription-plans"],
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subscription_plans")
        .select("tier, display_name, price_ngn")
        .order("price_ngn", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
  // subscription_plans is the source of truth for prices; PLANS only supplies marketing copy.
  const displayPlans = PLANS.map((plan) => {
    const stored = storedPlans.find((item) => item.tier === plan.tier);
    return {
      ...plan,
      displayName: plan.tier === "vip" ? "VIP" : (stored?.display_name ?? plan.tier),
      price: stored ? Number(stored.price_ngn) : null,
    };
  });
  const onPaymentSubmitted = async () => {
    setSelected(null);
    await Promise.all([
      Promise.resolve(onChange()),
      qc.invalidateQueries({ queryKey: ["tile-entitlements"] }),
      qc.invalidateQueries({ queryKey: ["wallet-balance"] }),
      qc.invalidateQueries({ queryKey: ["wallet-transactions"] }),
    ]);
  };
  const selectedPlan = displayPlans.find((plan) => plan.tier === selected);
  const selectedPrice = selectedPlan?.price ?? null;
  const shortfall = selectedPrice == null ? 0 : Math.max(0, selectedPrice - walletBalance);
  const purchaseWithWallet = async () => {
    if (!selected || selectedPrice == null || walletBalance < selectedPrice) return;
    const confirmed = await confirm({
      title: `Pay ${formatNaira(selectedPrice)} from your Tile Wallet?`,
      description: `Your wallet balance will be charged immediately and your ${selected.toUpperCase()} plan will be active for 30 days.`,
      confirmLabel: "Pay from Wallet",
    });
    if (!confirmed) return;
    setPurchaseBusy(true);
    const { error } = await rpcUntyped("purchase_plan_with_wallet", { p_tier: selected });
    setPurchaseBusy(false);
    if (error) return showError(error, "We couldn't purchase this plan from your wallet.");
    toast.success(`${selected.toUpperCase()} plan activated for 30 days.`);
    await onPaymentSubmitted();
  };
  const currentCapabilities = [
    {
      label: "Verified Vendor Badge",
      enabled: entitlements?.verified_vendor_badge === true,
      anchor: "#vendor-kyc",
    },
    {
      label: "Custom Shop URL",
      enabled: entitlements?.custom_shop_url === true,
      anchor: "#shop-url",
    },
    { label: "Shop QR code", enabled: entitlements?.qr_code === true, anchor: "#shop-qr" },
    { label: "Top Ads", enabled: isTopAdsEntitled(entitlements?.top_ads), anchor: "#top-ads" },
    {
      label: "Basic Analytics",
      enabled: hasVendorAnalytics(entitlements?.analytics_level),
      anchor: "#vendor-analytics",
    },
    {
      label: "Homepage Priority",
      enabled: entitlements?.homepage_priority === true,
      anchor: "/#market",
    },
    {
      label: "Featured Vendor Placement",
      enabled: entitlements?.featured_vendor_eligible === true,
      anchor: "/#featured-vendors",
    },
    {
      label: "Product Performance Analytics",
      enabled:
        hasAdvancedVendorAnalytics(entitlements?.analytics_level) &&
        hasProOrVipEntitlement(entitlements),
      anchor: "#vendor-analytics",
    },
    {
      label: "Customer Inquiry Dashboard",
      enabled: hasProOrVipEntitlement(entitlements),
      anchor: "#customer-inquiries",
    },
    {
      label: "Social Sharing Toolkit",
      enabled: hasProOrVipEntitlement(entitlements),
      anchor: "#social-sharing",
    },
    {
      label: "Unlimited Listings",
      enabled: entitlements?.unlimited_listings === true,
      anchor: "#listings",
    },
    {
      label: "Unlimited Promotions",
      enabled: entitlements?.unlimited_promotions === true,
      anchor: "#top-ads",
    },
    {
      label: "Multiple Staff Accounts",
      enabled: entitlements?.multiple_staff_accounts === true,
      anchor: "#staff",
    },
    {
      label: "Advanced Analytics",
      enabled: entitlements?.advanced_analytics === true,
      anchor: "#vip-analytics",
    },
    {
      label: "Google Business Integration",
      enabled: entitlements?.google_business_integration === true,
      anchor: "#integrations",
    },
    {
      label: "Automated Social Posting",
      enabled: entitlements?.automated_social_posting === true,
      anchor: "#integrations",
    },
    {
      label: "AI Sales Assistant",
      enabled: entitlements?.ai_sales_assistant === true,
      anchor: "#ai-sales-assistant",
    },
    {
      label: "Priority Support",
      enabled: entitlements?.priority_support === true,
      anchor: "#support",
    },
  ];
  return (
    <Card className={`p-5 sm:p-6 ${DASHBOARD_CARD_CLASS}`}>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-300/15 bg-amber-300/[0.08] text-amber-200">
            <Crown className="h-5 w-5" />
          </span>
          <div>
            <h3 className="font-semibold text-white">Tile Pro plans</h3>
            <p className="mt-1 text-xs text-slate-400">
              One account subscription covers eligible Merchant and Artisan features.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-white/[0.08] bg-[#07170f]/75 px-4 py-3">
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
            Current plan
          </span>
          <span className="rounded-full border border-emerald-300/20 bg-emerald-300/[0.08] px-2.5 py-1 text-xs font-bold capitalize text-emerald-200">
            {tier}
          </span>
          {until && tier !== "free" && (
            <span className="text-xs text-slate-400">
              Active until {new Date(until).toLocaleDateString()}
            </span>
          )}
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        {displayPlans.map((p) => (
          <div
            key={p.tier}
            className={`flex h-full flex-col rounded-2xl border p-4 transition-all duration-200 sm:p-5 ${tier === p.tier ? "border-emerald-300/40 bg-[linear-gradient(145deg,rgba(52,211,153,0.1),rgba(7,23,15,0.8))] shadow-[0_0_28px_rgba(52,211,153,0.08)]" : "border-white/[0.08] bg-[#07170f]/60 hover:border-white/15 hover:bg-[#0b2016]"}`}
          >
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-300">
                {p.displayName}
              </p>
              {tier === p.tier ? (
                <span className="rounded-full bg-emerald-300/10 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-emerald-200">
                  Your plan
                </span>
              ) : p.tier === "pro" ? (
                <span className="rounded-full bg-emerald-300/10 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-emerald-200">
                  Popular
                </span>
              ) : null}
            </div>
            <p className="mt-3 text-2xl font-extrabold tracking-tight text-emerald-300">
              {p.price == null ? " - " : formatNaira(p.price)}
              <span className="ml-1 text-xs font-medium text-slate-500">/ 30 days</span>
            </p>
            <div className="my-4 h-px bg-white/[0.07]" />
            <ul className="flex-1 space-y-2.5 text-xs leading-5 text-slate-400">
              {p.perks.map((x) => (
                <li key={x} className="flex gap-2.5">
                  <span className="shrink-0 font-semibold text-emerald-300">Included:</span>
                  <span>{x}</span>
                </li>
              ))}
            </ul>
            <Button
              size="sm"
              disabled={(paidActive && tier !== p.tier) || p.price == null}
              onClick={() => setSelected(p.tier)}
              className={`mt-5 h-10 w-full rounded-xl font-semibold ${tier === p.tier ? "border border-emerald-300/20 bg-emerald-300/[0.08] text-emerald-100 hover:bg-emerald-300/[0.08]" : "bg-[#35d879] text-[#04120a] hover:bg-[#52e98f]"}`}
            >
              {selected === p.tier
                ? "Selected"
                : tier === p.tier && paidActive
                  ? "Renew plan"
                  : `Choose ${p.tier}`}
            </Button>
          </div>
        ))}
      </div>
      {selected && selectedPrice != null && (
        <div className="mt-4 space-y-3 rounded-xl border border-emerald-300/15 bg-emerald-300/[0.04] p-4">
          {walletBalance >= selectedPrice ? (
            <>
              <p className="text-sm text-slate-200">
                Wallet balance: <b>{formatNaira(walletBalance)}</b> · Plan price: <b>{formatNaira(selectedPrice)}</b>
              </p>
              <Button onClick={purchaseWithWallet} disabled={purchaseBusy} className="w-full bg-[#35d879] font-semibold text-[#04120a] hover:bg-[#52e98f] sm:w-auto">
                {purchaseBusy ? "Processing payment…" : "Pay from Wallet"}
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-200">
                Wallet balance: <b>{formatNaira(walletBalance)}</b> · Required: <b>{formatNaira(selectedPrice)}</b>
              </p>
              <p className="text-sm text-amber-200">Wallet shortfall: <b>{formatNaira(shortfall)}</b></p>
              <Button onClick={() => onFundWallet(shortfall)} className="bg-[#35d879] font-semibold text-[#04120a] hover:bg-[#52e98f]">
                Fund Wallet via PalmPay
              </Button>
            </>
          )}
        </div>
      )}
      {paidActive && (
        <p className="mt-3 text-xs text-slate-400">
          Your {tier.toUpperCase()} plan is active until {until ? new Date(until).toLocaleDateString() : "you or an admin change it"}. You can switch to a different paid plan after it ends.
        </p>
      )}
      <div className="mt-5 rounded-2xl border border-white/[0.08] bg-[#07170f]/65 p-4 sm:p-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-100">Features on your current plan</p>
            <p className="mt-1 text-xs text-slate-500">
              Live access comes from your account entitlements.
            </p>
          </div>
          <span className="text-[10px] text-slate-500">
            {entitlementsLoading ? "Checking access..." : "Updated with your plan"}
          </span>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {currentCapabilities.map((capability) => (
            <a
              key={capability.label}
              href={capability.anchor}
              onClick={(event) => {
                if (capability.anchor === "#support") {
                  event.preventDefault();
                  onSelectTab();
                }
              }}
              className="flex min-w-0 items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 transition-colors hover:bg-white/[0.05]"
            >
              {entitlementsLoading ? (
                <span className="h-4 w-4 shrink-0 rounded-full bg-white/10" />
              ) : capability.enabled ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
              ) : (
                <LockKeyhole className="h-4 w-4 shrink-0 text-slate-500" />
              )}
              <span className="truncate text-xs font-medium text-slate-300">
                {capability.label}
              </span>
              <span className="ml-auto text-[10px] text-slate-500">
                {entitlementsLoading ? "" : capability.enabled ? "Available" : "Locked"}
              </span>
            </a>
          ))}
        </div>
      </div>
      <p className="mt-5 flex items-center gap-2 text-xs text-slate-500">
        <Wallet className="h-3.5 w-3.5 text-emerald-300/70" />
        Plans are paid from verified Tile Wallet funds and activate immediately after purchase.
      </p>
    </Card>
  );
}

function ListingRow({
  l,
  ownerId,
  unlimitedPromotions,
  onChange,
}: {
  l: {
    id: string;
    title: string;
    type: string;
    status: string;
    category?: string;
    condition?: string | null;
    brand?: string | null;
    location?: string;
    images?: string[];
    is_promoted?: boolean;
    expires_at?: string | null;
    promotion_expires_at?: string | null;
  };
  ownerId: string;
  unlimitedPromotions: boolean;
  onChange: () => void;
}) {
  const confirm = useConfirmAction();
  const qc = useQueryClient();
  const expiresAt = l.expires_at ? new Date(l.expires_at) : null;
  const daysLeft = expiresAt ? Math.ceil((expiresAt.getTime() - Date.now()) / 86400000) : null;
  const [stats, setStats] = useState<{
    views: number;
    clicks: number;
    saves: number;
    chats: number;
    impressions: number;
    phone_clicks: number;
  } | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [promotionExpiry, setPromotionExpiry] = useState(l.promotion_expires_at ?? null);
  const [editForm, setEditForm] = useState<{
    title: string;
    description: string;
    price: string;
    category: string;
    condition: "new" | "used_like_new" | "used_good" | "used_fair" | "";
    brand: string;
    stateId: string;
    lgaId: string;
    images: string[];
  }>({
    title: l.title,
    description: "",
    price: "",
    category: l.category ?? "",
    condition: "",
    brand: l.brand ?? "",
    stateId: "",
    lgaId: "",
    images: l.images ?? [],
  });
  const [newImages, setNewImages] = useState<File[]>([]);
  const [newImagePreviews, setNewImagePreviews] = useState<string[]>([]);
  const originalImagesRef = useRef<string[]>([]);
  const statesQuery = useQuery({
    queryKey: ["post-states"],
    queryFn: async () => {
      const { data, error } = await supabase.from("states").select("id, name").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const states = statesQuery.data ?? [];
  const lgasQuery = useQuery({
    queryKey: ["post-lgas", editForm.stateId],
    enabled: !!editForm.stateId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("lgas")
        .select("id, name")
        .eq("state_id", editForm.stateId)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const lgas = lgasQuery.data ?? [];
  const hasActiveTopAd = promotionExpiry
    ? new Date(promotionExpiry).getTime() > Date.now()
    : l.is_promoted === true;

  useEffect(() => () => newImagePreviews.forEach((url) => URL.revokeObjectURL(url)), [newImagePreviews]);

  useEffect(() => {
    setPromotionExpiry(l.promotion_expires_at ?? null);
  }, [l.promotion_expires_at]);

  useEffect(() => {
    let cancel = false;

    supabase
      .rpc("owner_listing_stats_v2", {
        p_listing_id: l.id,
      })
      .then(({ data, error }) => {
        if (error) return;

        if (!cancel && data?.length) {
          setStats(data[0]);
        }
      });

    return () => {
      cancel = true;
    };
  }, [l.id]);

  const renew = async () => {
    const wasExpired = (l as { status?: string }).status === "expired";
    const { error } = await supabase.rpc("renew_listing", { _listing_id: l.id });
    if (error) return showError(error, "We couldn't renew this listing. Please try again.");
    toast.success(
      wasExpired ? "Republished for 30 days (standard visibility)" : "Renewed for 30 days",
    );
    onChange();
  };

  const remove = async () => {
    const confirmed = await confirm({
      title: "Delete this listing?",
      description: "This permanently removes the ad from your account and cannot be undone.",
      confirmLabel: "Delete listing",
      destructive: true,
    });
    if (!confirmed) return;
    const { error } = await supabase.from("listings").delete().eq("id", l.id).eq("user_id", ownerId);
    if (error) return showError(error, "We couldn't delete this listing. Please try again.");
    toast.success("Ad deleted");
    onChange();
  };

  const openEdit = async () => {
    const { data, error } = await supabase
      .from("listings")
      .select("title,description,price,category,condition,brand,location,images")
      .eq("id", l.id)
      .eq("user_id", ownerId)
      .maybeSingle();
    if (error) return showError(error, "We couldn't load this listing for editing.");
    if (!data) return toast.error("This listing could not be found.");

    let stateList = states;
    if (!stateList.length) {
      const result = await statesQuery.refetch();
      if (result.error) return showError(result.error, "We couldn't load the state list.");
      stateList = result.data ?? [];
    }
    const locationParts = (data.location ?? "").split(",").map((part) => part.trim());
    const stateName = locationParts[locationParts.length - 1] ?? "";
    const matchedState = stateList.find((state) => state.name.toLowerCase() === stateName.toLowerCase());
    let matchedLgaId = "";
    if (matchedState && locationParts.length > 1) {
      const { data: locationLgas, error: lgaError } = await supabase
        .from("lgas")
        .select("id, name")
        .eq("state_id", matchedState.id);
      if (lgaError) return showError(lgaError, "We couldn't load local government areas.");
      const locationLga = locationParts[0]?.toLowerCase();
      matchedLgaId = locationLgas?.find((item) => item.name.toLowerCase() === locationLga)?.id ?? "";
    }
    setNewImages([]);
    setNewImagePreviews([]);
    originalImagesRef.current = data.images ?? [];
    setEditForm({
      title: data.title,
      description: data.description,
      price: data.price?.toString() ?? "",
      category: data.category,
      condition: data.condition ?? "",
      brand: data.brand ?? "",
      stateId: matchedState?.id ?? "",
      lgaId: matchedLgaId,
      images: data.images ?? [],
    });
    setEditOpen(true);
  };

  const cleanupUploadedImages = async (paths: string[]) => {
    if (!paths.length) return;
    const { error } = await supabase.storage.from("listings").remove(paths);
    if (error) showError(error, "Temporary listing images could not be cleaned up.");
  };

  const saveEdit = async () => {
    const selectedState = states.find((state) => state.id === editForm.stateId);
    const selectedLga = lgas.find((lga) => lga.id === editForm.lgaId);
    if (!selectedState || !selectedLga) return toast.error("Select a state and local government area.");
    if (!editForm.category) return toast.error("Select a listing category.");
    if (editForm.images.length + newImages.length > 8) return toast.error("A listing can have up to 8 images.");

    const uploadedPaths: string[] = [];
    for (const file of newImages) {
      try {
        const optimized = await optimizeListingImage(file);
        const extension = optimized.name.split(".").pop() || "jpg";
        const path = `${ownerId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from("listings")
          .upload(path, optimized, { upsert: false, contentType: optimized.type });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
      } catch (error) {
        await cleanupUploadedImages(uploadedPaths);
        return showError(error, "We couldn't upload the listing images. Please try again.");
      }
    }

    const { data: updated, error } = await rpcUntyped("owner_update_listing", {
      p_listing_id: l.id,
      p_title: editForm.title.trim(),
      p_description: editForm.description.trim(),
      p_price: editForm.price ? Number(editForm.price) : null,
      p_category: editForm.category,
      p_condition: editForm.condition || null,
      p_brand: editForm.brand.trim() || null,
      p_location: `${selectedLga.name}, ${selectedState.name}`,
      p_images: [...editForm.images, ...uploadedPaths],
    });
    if (error || !updated) {
      await cleanupUploadedImages(uploadedPaths);
      return showError(error ?? new Error("Listing update was not confirmed."), "We couldn't save your listing changes. Please try again.");
    }
    const removedPaths = originalImagesRef.current.filter((path) => !editForm.images.includes(path));
    if (removedPaths.length) {
      const { error: cleanupError } = await supabase.storage.from("listings").remove(removedPaths);
      if (cleanupError) showError(cleanupError, "Your listing was updated, but removed image files could not be cleaned up.");
    }
    originalImagesRef.current = [...editForm.images, ...uploadedPaths];
    toast.success("Ad updated  -  pending re-review");
    setEditOpen(false);
    await refreshListingViews();
  };

  const refreshListingViews = async () => {
    await Promise.all([
      Promise.resolve(onChange()),
      qc.invalidateQueries({ queryKey: ["listings"] }),
      qc.invalidateQueries({ queryKey: ["public-marketplace-catalog"] }),
      qc.invalidateQueries({ queryKey: ["shop-listings"] }),
    ]);
  };

  const deactivate = async () => {
    const confirmed = await confirm({
      title: "Take down this listing?",
      description: "The listing will be paused and hidden from public search. You can reactivate it later for admin review.",
      confirmLabel: "Take down listing",
      destructive: true,
    });
    if (!confirmed) return;
    const { error } = await rpcUntyped("owner_pause_listing", { p_listing_id: l.id });
    if (error) return showError(error, "We couldn't deactivate this listing.");
    toast.success("Listing taken down.");
    await refreshListingViews();
  };

  const reactivate = async () => {
    const confirmed = await confirm({
      title: "Submit this listing for review?",
      description: "The paused listing will return to pending and stay hidden until an admin approves it.",
      confirmLabel: "Submit for review",
    });
    if (!confirmed) return;
    const { error } = await rpcUntyped("owner_reactivate_listing", { p_listing_id: l.id });
    if (error) return showError(error, "We couldn't submit this listing for re-review.");
    toast.success("Listing submitted for re-review.");
    await refreshListingViews();
  };

  const addImages = (files: FileList | null) => {
    if (!files?.length) return;
    const additions = Array.from(files);
    if (additions.some((file) => !["image/png", "image/jpeg", "image/webp", "image/avif"].includes(file.type))) {
      return toast.error("Choose PNG, JPG, WebP or AVIF images.");
    }
    if (editForm.images.length + newImages.length + additions.length > 8) {
      return toast.error("A listing can have up to 8 images.");
    }
    setNewImages((current) => [...current, ...additions]);
    setNewImagePreviews((current) => [...current, ...additions.map((file) => URL.createObjectURL(file))]);
  };

  const promote = async () => {
    const { data: authData } = await supabase.auth.getUser();
    const userId = authData.user?.id;

    if (!userId) {
      toast.error("User not authenticated");
      return;
    }
    setPromoting(true);
    try {
      const eligibility = await rpcUntyped("can_promote_listing", { _listing_id: l.id });
      if (eligibility.error) {
        showError(eligibility.error, "We couldn't check Top Ad eligibility. Please try again.");
        return;
      }
      const eligibilityData = Array.isArray(eligibility.data)
        ? eligibility.data[0]
        : eligibility.data;
      const eligibilityRow =
        eligibilityData && typeof eligibilityData === "object"
          ? (eligibilityData as Record<string, unknown>)
          : null;
      if (eligibilityData !== true && eligibilityRow?.allowed !== true) {
        const reason = String(
          eligibilityRow?.reason ?? eligibilityRow?.message ?? "",
        ).toLowerCase();
        const message =
          reason.includes("plan") || reason.includes("subscription")
            ? "An eligible Tile plan is required to use a Top Ad."
            : reason.includes("limit") || reason.includes("allowance") || reason.includes("quota")
              ? "Your Top Ad allowance has been used for the current plan period."
              : reason.includes("active") || reason.includes("approved")
                ? "Only an active, approved listing can become a Top Ad."
                : reason.includes("already_top_ad") || reason.includes("already promoted")
                  ? "This listing is already using a Top Ad."
                  : "This listing can't be promoted right now.";
        toast.error(message);
        return;
      }

      const { data, error } = await rpcUntyped("activate_top_ad", {
        _listing_id: l.id,
        _days: 7,
      });
      if (error) {
        showError(error, "We couldn't activate this Top Ad. Please try again.");
        return;
      }
      const activation = Array.isArray(data) ? data[0] : data;
      const activationRow =
        activation && typeof activation === "object"
          ? (activation as Record<string, unknown>)
          : null;
      if (
        activationRow?.success === false ||
        activationRow?.activated === false ||
        activationRow?.allowed === false ||
        activation === false
      ) {
        const reason = String(activationRow?.reason ?? "").toLowerCase();
        toast.error(
          !unlimitedPromotions && (reason.includes("limit") || reason.includes("allowance"))
            ? "Your Top Ad allowance has been used for the current plan period."
            : "This Top Ad couldn't be activated. Please try again.",
        );
        return;
      }
      const expiryValue =
        activationRow?.expires_at ??
        activationRow?.promotion_expires_at ??
        activationRow?.top_ad_expires_at ??
        activationRow?.ends_at ??
        activationRow?.top_ad_until;
      const expiryCandidate =
        typeof expiryValue === "string"
          ? expiryValue
          : typeof activation === "string"
            ? activation
            : null;
      const expiry =
        expiryCandidate && !Number.isNaN(new Date(expiryCandidate).getTime())
          ? expiryCandidate
          : null;
      setPromotionExpiry(expiry);
      toast.success(
        expiry
          ? "Top Ad active until " + new Date(expiry).toLocaleDateString() + "."
          : "Top Ad activated for 7 days.",
      );
      await Promise.all([
        Promise.resolve(onChange()),
        qc.invalidateQueries({ queryKey: ["tile-entitlements", userId] }),
        qc.invalidateQueries({ queryKey: ["tile-top-ad-status"] }),
        qc.invalidateQueries({ queryKey: ["vendor-analytics", userId] }),
        qc.invalidateQueries({ queryKey: ["listings"] }),
        qc.invalidateQueries({ queryKey: ["public-marketplace-catalog"] }),
        qc.invalidateQueries({ queryKey: ["shop-listings"] }),
      ]);
    } catch (error) {
      showError(error, "We couldn't activate this Top Ad. Please try again.");
    } finally {
      setPromoting(false);
    }

    toast.success("Listing promoted successfully");
    onChange();
  };

  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Link
          to="/listing/$id"
          params={{ id: l.id }}
          className="line-clamp-2 font-semibold text-slate-100 transition-colors hover:text-emerald-200"
        >
          {l.title}
        </Link>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <Badge
            variant={
              l.status === "approved"
                ? "default"
                : l.status === "rejected"
                  ? "destructive"
                  : "secondary"
            }
            className="capitalize"
          >
            {l.status}
          </Badge>
          <Badge className="border border-emerald-300/15 bg-emerald-300/[0.08] text-emerald-100 capitalize">
            {l.type}
          </Badge>
          {l.status === "approved" && (
            <Button
              size="sm"
              variant={l.is_promoted ? "default" : "outline"}
              className="h-8 rounded-lg border-white/15 bg-white/[0.03] px-3 text-xs text-slate-100 hover:border-emerald-300/30 hover:bg-emerald-300/[0.08] hover:text-emerald-100"
              disabled={l.is_promoted}
              onClick={promote}
            >
              <Sparkles className="h-3 w-3 mr-1" />
              {promoting ? "Checking..." : hasActiveTopAd ? "Promoted" : "Promote"}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            aria-label={`Edit ${l.title}`}
            className="h-8 w-8 rounded-lg border-white/10 bg-white/[0.03] p-0 text-slate-300 hover:bg-white/[0.08] hover:text-white"
            onClick={openEdit}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          {l.status === "paused" ? (
            <Button
              size="sm"
              variant="outline"
              aria-label={`Reactivate ${l.title}`}
              onClick={reactivate}
            >
              <Play className="mr-1 h-3.5 w-3.5" /> Reactivate
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              aria-label={`Take down ${l.title}`}
              onClick={deactivate}
            >
              <Pause className="mr-1 h-3.5 w-3.5" /> Take down
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            aria-label={`Delete ${l.title}`}
            className="h-8 w-8 rounded-lg border-red-300/15 bg-red-300/[0.04] p-0 text-red-300 hover:bg-red-400/10 hover:text-red-200"
            onClick={remove}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      {hasActiveTopAd && promotionExpiry && (
        <p className="mt-2 text-xs font-medium text-emerald-200">
          Promoted until {new Date(promotionExpiry).toLocaleDateString()}.
        </p>
      )}
      {stats && (
        <details className="group mt-3 rounded-xl border border-white/[0.08] bg-[#07170f]/65 open:border-emerald-300/20">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-3.5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-300">
                Listing Performance
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {stats.views} view{stats.views === 1 ? "" : "s"} | {stats.clicks} click
                {stats.clicks === 1 ? "" : "s"} | {stats.chats} chat{stats.chats === 1 ? "" : "s"}
              </p>
            </div>

            <span className="text-xs text-slate-500">Details</span>
          </summary>

          <div className="border-t border-white/[0.07] p-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded-xl border border-white/[0.07] bg-[#0c2017] p-3">
                <div className="flex items-center gap-2 text-slate-500">
                  <MousePointerClick className="h-4 w-4" />
                  <span className="text-xs">Impressions</span>
                </div>
                <p className="mt-1 text-lg font-bold text-slate-100">{stats.impressions}</p>
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-[#0c2017] p-3">
                <div className="flex items-center gap-2 text-slate-500">
                  <MousePointerClick className="h-4 w-4" />
                  <span className="text-xs">Card Clicks</span>
                </div>
                <p className="mt-1 text-lg font-bold text-slate-100">{stats.clicks}</p>
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-[#0c2017] p-3">
                <div className="flex items-center gap-2 text-slate-500">
                  <Eye className="h-4 w-4" />
                  <span className="text-xs">Views</span>
                </div>
                <p className="mt-1 text-lg font-bold text-slate-100">{stats.views}</p>
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-[#0c2017] p-3">
                <div className="flex items-center gap-2 text-slate-500">
                  <Heart className="h-4 w-4" />
                  <span className="text-xs">Saves</span>
                </div>
                <p className="mt-1 text-lg font-bold text-slate-100">{stats.saves}</p>
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-[#0c2017] p-3">
                <div className="flex items-center gap-2 text-slate-500">
                  <MessageCircle className="h-4 w-4" />
                  <span className="text-xs">Chats</span>
                </div>
                <p className="mt-1 text-lg font-bold text-slate-100">{stats.chats}</p>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/[0.07] bg-[#0c2017] p-3">
                <p className="text-xs text-slate-500">View Rate</p>

                <p className="mt-1 text-lg font-bold">
                  {stats.impressions > 0
                    ? `${((stats.views / stats.impressions) * 100).toFixed(1)}%`
                    : "0%"}
                </p>

                <p className="mt-1 text-xs text-slate-500">
                  {stats.views} view{stats.views === 1 ? "" : "s"} from {stats.impressions}{" "}
                  impression{stats.impressions === 1 ? "" : "s"}
                </p>
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-[#0c2017] p-3">
                <p className="text-xs text-slate-500">Lead Engagement</p>

                <p className="mt-1 text-lg font-bold">
                  {stats.views > 0
                    ? `${(((stats.saves + stats.chats) / stats.views) * 100).toFixed(1)}%`
                    : "0%"}
                </p>

                <p className="mt-1 text-xs text-slate-500">
                  {stats.saves + stats.chats} actions from {stats.views} view
                  {stats.views === 1 ? "" : "s"}
                </p>
              </div>
            </div>
          </div>
        </details>
      )}
      {daysLeft !== null && l.status === "approved" && daysLeft <= 3 && daysLeft > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-red-300/15 bg-red-400/[0.06] p-3 text-xs text-red-200">
          <AlertTriangle className="h-3 w-3" /> Expires in {daysLeft} day{daysLeft === 1 ? "" : "s"}
          .
          <Button
            size="sm"
            variant="outline"
            className="ml-auto h-8 rounded-lg border-red-200/20 bg-transparent text-red-100 hover:bg-red-400/10 hover:text-white"
            onClick={renew}
          >
            <RefreshCw className="mr-1 h-3 w-3" />
            Renew 30 days
          </Button>
        </div>
      )}
      {l.status === "expired" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-xs text-slate-300">
          <AlertTriangle className="h-3 w-3" /> Expired - hidden from buyers and deleted 30 days
          after expiry. Republished ads get standard (free) visibility.
          <Button
            size="sm"
            variant="outline"
            className="ml-auto h-8 rounded-lg border-white/15 bg-white/[0.03] text-slate-100 hover:bg-white/[0.08]"
            onClick={renew}
          >
            <RefreshCw className="mr-1 h-3 w-3" />
            Republish
          </Button>
        </div>
      )}
      {daysLeft !== null && daysLeft > 3 && l.status === "approved" && (
        <p className="mt-2 text-xs text-slate-500">{daysLeft} days left</p>
      )}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit ad</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor={`listing-title-${l.id}`}>Title</Label>
              <Input
                id={`listing-title-${l.id}`}
                value={editForm.title}
                onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor={`listing-description-${l.id}`}>Description</Label>
              <Textarea
                id={`listing-description-${l.id}`}
                rows={5}
                value={editForm.description}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Price (NGN)</Label>
                <Input
                  type="number"
                  value={editForm.price}
                  onChange={(e) => setEditForm({ ...editForm, price: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Brand</Label>
                <Input
                  value={editForm.brand}
                  onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Category</Label>
                <Select
                  value={editForm.category}
                  onValueChange={(category) => setEditForm({ ...editForm, category })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose category" />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.filter((category) => category.type === l.type).map((category) => (
                      <SelectItem key={category.slug} value={category.slug}>
                        {category.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Condition</Label>
                <Select
                  value={editForm.condition || "none"}
                  onValueChange={(condition) =>
                    setEditForm({
                      ...editForm,
                      condition:
                        condition === "none" ? "" : (condition as typeof editForm.condition),
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose condition" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not specified</SelectItem>
                    <SelectItem value="new">Brand new</SelectItem>
                    <SelectItem value="used_like_new">Used - Like new</SelectItem>
                    <SelectItem value="used_good">Used - Good</SelectItem>
                    <SelectItem value="used_fair">Used - Fair</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>State</Label>
                <Select
                  value={editForm.stateId}
                  onValueChange={(stateId) => setEditForm({ ...editForm, stateId, lgaId: "" })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose state" />
                  </SelectTrigger>
                  <SelectContent>
                    {states.map((state) => (
                      <SelectItem key={state.id} value={state.id}>
                        {state.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Local government area</Label>
                <Select
                  value={editForm.lgaId}
                  onValueChange={(lgaId) => setEditForm({ ...editForm, lgaId })}
                  disabled={!editForm.stateId}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose LGA" />
                  </SelectTrigger>
                  <SelectContent>
                    {lgas.map((lga) => (
                      <SelectItem key={lga.id} value={lga.id}>
                        {lga.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Listing images (up to 8)</Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {editForm.images.map((image, index) => (
                  <div key={image} className="relative overflow-hidden rounded-lg border">
                    <SignedImage
                      path={image}
                      alt={`Listing image ${index + 1}`}
                      className="h-24 w-full object-cover"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="destructive"
                      aria-label={`Remove image ${index + 1}`}
                      className="absolute right-1 top-1 h-7 w-7"
                      onClick={() =>
                        setEditForm({
                          ...editForm,
                          images: editForm.images.filter((_, imageIndex) => imageIndex !== index),
                        })
                      }
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                {newImagePreviews.map((preview, index) => (
                  <div key={preview} className="relative overflow-hidden rounded-lg border">
                    <img
                      src={preview}
                      alt={`New listing image ${index + 1}`}
                      className="h-24 w-full object-cover"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="destructive"
                      aria-label={`Remove new image ${index + 1}`}
                      className="absolute right-1 top-1 h-7 w-7"
                      onClick={() => {
                        setNewImages((current) =>
                          current.filter((_, imageIndex) => imageIndex !== index),
                        );
                        setNewImagePreviews((current) =>
                          current.filter((_, imageIndex) => imageIndex !== index),
                        );
                      }}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <Label
                htmlFor={`listing-images-${l.id}`}
                className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm hover:bg-muted"
              >
                Add images
                <Input
                  id={`listing-images-${l.id}`}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/avif"
                  multiple
                  className="sr-only"
                  onChange={(event) => {
                    addImages(event.target.files);
                    event.currentTarget.value = "";
                  }}
                  disabled={editForm.images.length + newImages.length >= 8}
                />
              </Label>
            </div>
            <p className="text-xs text-muted-foreground">Edits send the ad back to admin review.</p>
          </div>
          <DialogFooter>
            <Button onClick={() => void saveEdit()} className="bg-accent text-accent-foreground">
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}
function ArtisanProfileCard({
  profile,
}: {
  profile: NonNullable<ReturnType<typeof useAuth>["profile"]>;
}) {
  return (
    <Card className={`p-5 sm:p-6 ${DASHBOARD_CARD_CLASS}`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 font-semibold text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-300/10 text-emerald-300">
              <Briefcase className="h-4 w-4" />
            </span>
            Artisan Profile
          </h3>
          <p className="mt-2 text-sm text-slate-400">Manage your public artisan profile.</p>
        </div>

        <Button
          asChild
          variant="outline"
          className="rounded-xl border-white/15 bg-white/[0.03] text-slate-100 hover:bg-white/[0.08] hover:text-white"
        >
          <Link to="/artisan/edit">
            <Pencil className="h-4 w-4 mr-2" />
            Edit Profile
          </Link>
        </Button>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-white/[0.07] bg-[#07170f]/60 p-4">
          <p className="text-xs font-medium text-slate-400">Profession</p>
          <p className="mt-1 font-semibold text-slate-100">{profile.profession || "Not set"}</p>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#07170f]/60 p-4">
          <p className="text-xs font-medium text-slate-400">Experience</p>
          <p className="mt-1 font-semibold text-slate-100">{profile.years_experience ?? 0} years</p>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#07170f]/60 p-4">
          <p className="text-xs font-medium text-slate-400">Starting Price</p>
          <p className="mt-1 font-semibold text-slate-100">
            {profile.starting_price ? formatNaira(profile.starting_price) : "Not set"}
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#07170f]/60 p-4">
          <p className="text-xs font-medium text-slate-400">Rating</p>
          <p className="mt-1 font-semibold text-slate-100"> {profile.avg_rating ?? 0}</p>
        </div>
      </div>

      <div className="mt-5 flex gap-2">
        <Button
          asChild
          variant="outline"
          className="rounded-xl border-white/15 bg-white/[0.03] text-slate-100 hover:bg-white/[0.08] hover:text-white"
        >
          <Link to="/artisans/$id" params={{ id: profile.id }}>
            View Public Profile
          </Link>
        </Button>
      </div>
    </Card>
  );
}
