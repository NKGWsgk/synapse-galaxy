"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sendGAEvent } from "@next/third-parties/google";
import { AnimatePresence, motion } from "framer-motion";
import type { User } from "@supabase/supabase-js";
import { isAllowedSynapseUrl,
  ALLOWED_SYNAPSE_ALERT_MESSAGE,
  ALLOWED_SYNAPSE_URL_MESSAGE,
  synapseUrlFieldError,
} from "@/lib/contentPlatform";
import { isAmazonUrl } from "@/lib/amazon";
import { SYNAPSE_EDGE_REASON_MAX_CHARS, SYNAPSE_EDGE_TITLE_MAX_CHARS } from "@/lib/synapseLimits";
import { formatWorkDisplayTitle, getOgpImageDisplaySrc } from "@/lib/ogpDisplay";
import {
  clearSmartInputDraft,
  hasSmartInputDraftContent,
  loadSmartInputDraft,
  saveSmartInputDraft,
} from "@/lib/smartInputDraft";
import { createBrowserClient } from "@/lib/supabase/browser";
import { useAuthFeedback } from "./AuthFeedback";

type OgpPreview = {
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  siteName: string | null;
};

type SearchResult = {
  url: string;
  title: string | null;
  imageUrl: string | null;
  siteName: string | null;
};

const ogpPreviewCache = new Map<string, OgpPreview>();

function isValidUrl(s: string): boolean {
  try { new URL(s); return true; } catch { return false; }
}

function isLikelyUrl(q: string): boolean {
  try {
    new URL(q);
    return true;
  } catch {
    return false;
  }
}

function endpointFieldError(value: string): string | null {
  const err = synapseUrlFieldError(value);
  if (!err) return null;
  const trimmed = value.trim();
  if (trimmed && !isLikelyUrl(trimmed)) {
    return "候補から作品を選ぶか、URLを入力してください";
  }
  return err;
}

function validateSynapseEndpointUrls(source: string, target: string): string | null {
  const srcErr = endpointFieldError(source);
  if (srcErr) return `出発作品: ${srcErr}`;
  const tgtErr = endpointFieldError(target);
  if (tgtErr) return `着地作品: ${tgtErr}`;
  return null;
}

function PlatformUrlAlert({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="mt-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] leading-snug text-rose-800"
    >
      {message}
    </p>
  );
}

function AllowedUrlHint() {
  return (
    <span className="group relative inline-flex shrink-0 align-middle">
      <button
        type="button"
        aria-label="作品の入力方法について"
        className="inline-flex h-3.5 w-3.5 items-center justify-center text-zinc-400 transition hover:text-[#1A1B50] focus:outline-none focus:ring-2 focus:ring-[#1A1B50]/10"
      >
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          <circle cx="12" cy="12" r="10" />
          <path strokeLinecap="round" d="M12 16v-4M12 8h.01" />
        </svg>
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-[calc(100%+4px)] right-0 z-30 w-52 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-left text-[10px] leading-snug text-zinc-600 opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 sm:w-56"
      >
        {ALLOWED_SYNAPSE_URL_MESSAGE}
        <span className="mt-1 block text-zinc-500">登録済み作品はタイトルでも検索できます。</span>
      </span>
    </span>
  );
}

function WorkEndpointField({
  id,
  value,
  onChange,
  error,
  onTyping,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  error: string | null;
  onTyping?: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = value.trim();
    if (!q || isLikelyUrl(q)) {
      setResults([]);
      setOpen(false);
      return;
    }

    let cancelled = false;
    const t = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        const j = (await res.json()) as { results: SearchResult[] };
        if (cancelled) return;
        setResults(j.results);
        setOpen(true);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [value]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  function pickResult(url: string) {
    onChange(url);
    setOpen(false);
    setResults([]);
  }

  const trimmed = value.trim();
  const showDropdown = open && trimmed.length > 0 && !isLikelyUrl(trimmed);

  return (
    <div ref={rootRef} className="relative">
      <input
        id={id}
        className={[
          "w-full border-0 border-b bg-transparent px-0 py-1 text-sm text-[#0D0D1C] placeholder:text-zinc-400 focus:outline-none focus:ring-0",
          error
            ? "border-rose-300 focus:border-rose-400"
            : "border-[#1A1B50]/15 focus:border-[#1A1B50]",
        ].join(" ")}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          onTyping?.();
        }}
        onFocus={() => {
          if (trimmed && !isLikelyUrl(trimmed)) setOpen(true);
        }}
        placeholder="URL または 登録済み作品名…"
        required
        autoComplete="off"
      />
      {loading ? (
        <div className="pointer-events-none absolute right-0 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin rounded-full border-2 border-[#2D2F7A] border-t-transparent" />
      ) : null}
      {showDropdown ? (
        <div className="absolute left-0 top-full z-50 mt-1 w-full overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl">
          {loading ? (
            <p className="px-3 py-2.5 text-center text-[11px] text-zinc-400">検索中…</p>
          ) : results.length > 0 ? (
            results.map((r) => (
              <button
                key={r.url}
                type="button"
                onClick={() => pickResult(r.url)}
                className="flex w-full items-center gap-2 px-2.5 py-2 text-left transition hover:bg-zinc-50"
              >
                {r.imageUrl ? (
                  <img src={r.imageUrl} alt="" className="h-8 w-8 shrink-0 rounded-md object-cover" loading="lazy" />
                ) : (
                  <div className="h-8 w-8 shrink-0 rounded-md bg-zinc-100" />
                )}
                <div className="min-w-0 flex-1">
                  {r.siteName ? <p className="text-[10px] font-medium text-[#1A1B50]">{r.siteName}</p> : null}
                  <p className="truncate text-xs font-semibold text-zinc-900">{r.title ?? r.url}</p>
                </div>
              </button>
            ))
          ) : (
            <p className="px-3 py-2.5 text-center text-[11px] text-zinc-400">
              「{trimmed}」に一致する作品が見つかりません
            </p>
          )}
        </div>
      ) : null}
      {error ? <PlatformUrlAlert message={error} /> : null}
    </div>
  );
}

function OgpPreviewCard({ url, label }: { url: string; label: string }) {
  const [data, setData] = useState<OgpPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const imgRetriedRef = useRef(false);

  const loadOgp = useCallback(async (targetUrl: string, refresh = false) => {
    const qs = new URLSearchParams({ url: targetUrl });
    if (refresh) qs.set("refresh", "1");
    const r = await fetch(`/api/ogp?${qs.toString()}`);
    const j = (await r.json()) as OgpPreview & { error?: string };
    if (j.error) throw new Error(j.error);
    return {
      title: j.title ?? null,
      description: j.description ?? null,
      imageUrl: j.imageUrl ?? null,
      siteName: j.siteName ?? null,
    } satisfies OgpPreview;
  }, []);

  useEffect(() => {
    const u = url.trim();
    imgRetriedRef.current = false;
    if (!u) { setData(null); setLoading(false); setError(null); return; }
    if (!isValidUrl(u)) { setData(null); setLoading(false); setError("URL形式が正しくないかも"); return; }
    if (!isAllowedSynapseUrl(u)) {
      setData(null);
      setLoading(false);
      setError(ALLOWED_SYNAPSE_ALERT_MESSAGE);
      return;
    }

    const hit = ogpPreviewCache.get(u);
    const cacheUsable = hit && hit.title && hit.imageUrl && !(isAmazonUrl(u) && !hit.imageUrl);
    if (cacheUsable) { setData(hit); setLoading(false); setError(null); return; }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setImgError(false);

    const t = setTimeout(() => {
      void loadOgp(u, isAmazonUrl(u) && !hit?.imageUrl)
        .then((packed) => {
          if (cancelled) return;
          ogpPreviewCache.set(u, packed);
          setData(packed);
        })
        .catch((e: unknown) => {
          if (cancelled) return;
          setError(e instanceof Error ? e.message : "OGP取得に失敗");
          setData(null);
        })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 450);

    return () => { cancelled = true; clearTimeout(t); };
  }, [url, loadOgp]);

  const handleImgError = useCallback(() => {
    const u = url.trim();
    if (!u || imgRetriedRef.current) {
      setImgError(true);
      return;
    }
    imgRetriedRef.current = true;
    void loadOgp(u, true)
      .then((packed) => {
        ogpPreviewCache.set(u, packed);
        setData(packed);
        if (packed.imageUrl) setImgError(false);
        else setImgError(true);
      })
      .catch(() => setImgError(true));
  }, [url, loadOgp]);

  if (!url.trim()) return null;

  const title = formatWorkDisplayTitle(data?.title ?? null, url) ?? data?.title?.trim() ?? null;

  return (
    <div className="min-w-0 w-full rounded-[4px] border-l-2 border-l-[#1A1B50]/20 border border-[#1A1B50]/8 bg-zinc-50 p-2">
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-zinc-500">{label}</p>
        {loading ? <span className="text-[10px] text-zinc-400">取得中…</span> : null}
      </div>
      {error ? (
        <p className="text-xs leading-snug text-rose-600">{error}</p>
      ) : (
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="relative h-16 w-full shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100">
            {data?.imageUrl && !imgError ? (
              <img
                src={getOgpImageDisplaySrc(data.imageUrl, url)}
                alt=""
                className="absolute inset-0 h-full w-full object-cover object-center"
                loading="lazy"
                onError={handleImgError}
              />
            ) : null}
          </div>
          <div className="min-w-0">
            {data?.siteName ? (
              <p className="truncate text-[10px] font-medium leading-tight text-[#1A1B50]">{data.siteName}</p>
            ) : null}
            <p className="truncate text-xs font-semibold leading-snug text-zinc-900">
              {loading ? "読み込み中…" : (title ?? "（タイトル取得なし）")}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

const TITLE_MAX = SYNAPSE_EDGE_TITLE_MAX_CHARS;
const REASON_MAX = SYNAPSE_EDGE_REASON_MAX_CHARS;
const DRAFT_SAVE_MS = 400;

export function SmartInputPanel({
  user,
  onCreated,
}: {
  user: User | null;
  onCreated: (sourceUrl: string, synapseId?: string) => void;
}) {
  const supabase = useMemo(() => createBrowserClient(), []);
  const { notifySessionExpired } = useAuthFeedback();
  const draftUserId = user?.id ?? null;
  const draftScopeRef = useRef(draftUserId);
  const draftHydratedRef = useRef(false);
  const [sourceUrl, setSourceUrl] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** 計測用: いまの入力で post_start を送ったか（投稿できたら戻す） */
  const postStartSentRef = useRef(false);

  function trackPostStart() {
    if (postStartSentRef.current) return;
    postStartSentRef.current = true;
    sendGAEvent("event", "post_start");
  }

  useEffect(() => {
    const scope = draftUserId;
    draftScopeRef.current = scope;
    draftHydratedRef.current = false;
    const draft = loadSmartInputDraft(scope);
    if (draft) {
      setSourceUrl(draft.sourceUrl);
      setTargetUrl(draft.targetUrl);
      setTitle(draft.title);
      setDescription(draft.description);
    }
    draftHydratedRef.current = true;
  }, [draftUserId]);

  useEffect(() => {
    if (!draftHydratedRef.current) return;
    const scope = draftUserId;
    const draft = { sourceUrl, targetUrl, title, description };
    if (!hasSmartInputDraftContent(draft)) {
      clearSmartInputDraft(scope);
      return;
    }
    const t = window.setTimeout(() => {
      if (draftScopeRef.current !== scope) return;
      saveSmartInputDraft(scope, draft);
    }, DRAFT_SAVE_MS);
    return () => window.clearTimeout(t);
  }, [sourceUrl, targetUrl, title, description, draftUserId]);

  const sourceUrlError = endpointFieldError(sourceUrl);
  const targetUrlError = endpointFieldError(targetUrl);
  const hasUrlError = Boolean(sourceUrlError || targetUrlError);

  function clearFormMessage() {
    if (message && !message.includes("！")) setMessage(null);
  }

  function handleSubmitClick(e: FormEvent) {
    e.preventDefault();
    const urlErr = validateSynapseEndpointUrls(sourceUrl, targetUrl);
    if (urlErr) {
      setMessage(urlErr);
      return;
    }
    setMessage(null);
    setConfirmOpen(true);
  }

  async function confirmAndSubmit() {
    setLoading(true);
    setMessage(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token ?? null;

      const res = await fetch("/api/synapse/smart-input", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ sourceUrl, targetUrl, title: title.trim(), description }),
      });
      const data = await res.json();
      if (res.status === 401) {
        notifySessionExpired();
        setMessage("ログインが必要です");
        setConfirmOpen(false);
        return;
      }
      if (!res.ok) {
        setMessage(data.error ?? "保存に失敗しました");
        setConfirmOpen(false);
        return;
      }
      sendGAEvent("event", "synapse_created");
      postStartSentRef.current = false;
      setMessage("シナプスを繋ぎました！");
      const createdSourceUrl = sourceUrl.trim();
      clearSmartInputDraft(draftUserId);
      setSourceUrl("");
      setTargetUrl("");
      setTitle("");
      setDescription("");
      setConfirmOpen(false);
      const createdId = typeof data?.synapse?.id === "string" ? (data.synapse.id as string) : undefined;
      setTimeout(() => onCreated(createdSourceUrl, createdId), 800);
    } catch {
      setMessage("通信エラー");
      setConfirmOpen(false);
    } finally {
      setLoading(false);
    }
  }

  return (
    // onChange は中の入力欄すべての入力を受け取る（下書きの復元では呼ばれない）
    <form onSubmit={handleSubmitClick} onChange={trackPostStart} className="space-y-2">
      {!user ? (
        <div className="flex items-center gap-2 border-l-2 border-l-[#0891B2] bg-[#0891B2]/7 px-3 py-1.5">
          <svg className="h-3 w-3 shrink-0 text-[#0891B2]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <circle cx="12" cy="12" r="10" /><path strokeLinecap="round" d="M12 16v-4M12 8h.01" />
          </svg>
          <p className="text-xs text-[#0891B2]">Googleログインが必要です</p>
        </div>
      ) : null}

      <motion.div layout className="grid items-start gap-3 sm:grid-cols-2 sm:items-stretch sm:gap-1.5">
        <div className="flex min-w-0 flex-col space-y-0.5">
          <label htmlFor="synapse-source-url" className="block text-[11px] font-medium text-zinc-600">
            出発作品
          </label>
          <WorkEndpointField
            id="synapse-source-url"
            value={sourceUrl}
            onChange={setSourceUrl}
            error={sourceUrlError}
            onTyping={clearFormMessage}
          />
          {sourceUrl.trim() && !sourceUrlError ? (
            <OgpPreviewCard url={sourceUrl} label="出発作品" />
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col space-y-0.5">
          <div className="flex items-center gap-1">
            <label htmlFor="synapse-target-url" className="text-[11px] font-medium text-zinc-600">
              着地作品
            </label>
            <AllowedUrlHint />
          </div>
          <WorkEndpointField
            id="synapse-target-url"
            value={targetUrl}
            onChange={setTargetUrl}
            error={targetUrlError}
            onTyping={clearFormMessage}
          />
          {targetUrl.trim() && !targetUrlError ? (
            <OgpPreviewCard url={targetUrl} label="着地作品" />
          ) : null}
        </div>
      </motion.div>

      <div>
        <label className="block text-[11px] font-medium text-zinc-600">
          接続タイトル
          <input
            className="mt-0.5 w-full border-0 border-b border-[#1A1B50]/15 bg-transparent px-0 py-1 text-sm text-[#0D0D1C] placeholder:text-zinc-400 focus:border-[#1A1B50] focus:outline-none focus:ring-0"
            value={title}
            onChange={(e) => setTitle(e.target.value.slice(0, TITLE_MAX))}
            placeholder="例: 科学データの送信、言語と沈黙…"
            required
            maxLength={TITLE_MAX}
          />
        </label>
        <p className={`text-right text-[10px] tabular-nums ${title.length >= TITLE_MAX ? "text-rose-400" : "text-zinc-400"}`}>
          {title.length} / {TITLE_MAX}
        </p>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-zinc-600">
          接続理由
          <textarea
            className="mt-0.5 min-h-[56px] w-full border-0 border-b border-[#1A1B50]/15 bg-transparent px-0 py-1 text-sm text-[#0D0D1C] placeholder:text-zinc-400 focus:border-[#1A1B50] focus:outline-none focus:ring-0 resize-none"
            value={description}
            onChange={(e) => setDescription(e.target.value.slice(0, REASON_MAX))}
            placeholder="なぜこの2作品は繋がるのか…"
            required
            maxLength={REASON_MAX}
          />
        </label>
        <p
          className={`text-right text-[10px] tabular-nums ${description.length >= REASON_MAX ? "text-rose-400" : "text-zinc-400"}`}
        >
          {description.length} / {REASON_MAX}
        </p>
      </div>

      <button
        type="submit"
        disabled={loading || !user || hasUrlError}
        className="w-full rounded-[4px] bg-[#1A1B50] py-2 text-sm font-semibold text-white transition hover:bg-[#2D2F7A] disabled:opacity-40"
      >
        {loading ? "保存中…" : "シナプスを繋ぐ"}
      </button>

      {message ? (
        <div role="alert" className="space-y-1">
          <p className={`text-xs ${message.includes("！") ? "text-emerald-600" : "text-rose-700"}`}>
            {message}
          </p>
          {message.includes("！") ? (
            <p className="text-[11px] leading-relaxed text-zinc-400">
              💡 マップには、作品が2つ以上のシナプスで繋がると表示されます。フィードにはすぐ反映されます。
            </p>
          ) : null}
        </div>
      ) : null}

      {/* 確定確認モーダル */}
      <AnimatePresence>
        {confirmOpen ? (
          <motion.div
            className="fixed inset-0 z-[250] flex items-center justify-center p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <button
              type="button"
              aria-label="閉じる"
              className="absolute inset-0 bg-zinc-900/60 backdrop-blur-sm"
              onClick={() => !loading && setConfirmOpen(false)}
            />
            <motion.div
              className="relative z-10 w-full max-w-md overflow-hidden rounded-[4px] border border-[#1A1B50]/12 bg-white shadow-[0_24px_64px_rgba(0,0,0,0.18)]"
              initial={{ scale: 0.94, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94, y: 16 }}
              transition={{ type: "spring", stiffness: 420, damping: 34 }}
            >
              <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-5 py-3.5">
                <h3 className="text-sm font-bold text-zinc-900">この内容で繋ぎますか？</h3>
                <button
                  type="button"
                  onClick={() => !loading && setConfirmOpen(false)}
                  disabled={loading}
                  className="rounded-lg px-2 py-1 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-50"
                >
                  戻る
                </button>
              </div>

              <div className="max-h-[60vh] overflow-y-auto px-5 py-4 space-y-3">
                {/* 警告 */}
                <div className="border-l-2 border-l-rose-400 bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-700">
                  <p className="font-semibold">⚠ 確定後は内容を変更できません</p>
                </div>

                {/* OGP プレビュー */}
                <div className="grid gap-2 sm:grid-cols-2">
                  <OgpPreviewCard url={sourceUrl} label="出発作品" />
                  <OgpPreviewCard url={targetUrl} label="着地作品" />
                </div>

                {/* 接続タイトル */}
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-zinc-500">接続タイトル</p>
                  <p className="mt-1 text-sm font-semibold text-zinc-900">{title.trim() || "（未入力）"}</p>
                </div>

                {/* 接続理由 */}
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-zinc-500">接続理由</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-zinc-700">{description.trim() || "（未入力）"}</p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/50 px-5 py-3">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  disabled={loading}
                  className="rounded-[4px] px-4 py-1.5 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 disabled:opacity-40"
                >
                  戻って修正
                </button>
                <button
                  type="button"
                  onClick={confirmAndSubmit}
                  disabled={loading}
                  className="rounded-[4px] bg-[#1A1B50] px-5 py-1.5 text-sm font-semibold text-white transition hover:bg-[#2D2F7A] disabled:opacity-40"
                >
                  {loading ? "保存中…" : "確定して繋ぐ"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </form>
  );
}
