import sharp from "sharp";
import { OGP_BROWSER_UA } from "@/lib/ogp";

/** OGP 画像生成用の共通処理（サーバー専用）。 */

/** 必要な文字だけの日本語フォント（TTF）を Google Fonts から取る。User-Agent を付けないと TTF が返る。 */
export async function loadJpFont(text: string): Promise<ArrayBuffer | null> {
  try {
    const chars = Array.from(new Set(text)).join("");
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@700&text=${encodeURIComponent(chars)}`,
      { signal: AbortSignal.timeout(6000) },
    ).then((r) => r.text());
    const url = css.match(/src:\s*url\(([^)]+)\)\s*format\('(?:opentype|truetype)'\)/)?.[1];
    if (!url) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/** 表紙枠より、この倍率以上に横長の画像は「全体を見せる」入れ方にする */
const WIDE_IMAGE_RATIO = 1.25;

/**
 * 画像を表紙枠ぴったりの JPEG にする。ImageResponse は webp / avif を描けないため、必ず変換する。
 * 縦長はそのまま枠いっぱいに、横長（動画サービスのサムネなど）は左右を切らず、
 * 同じ画像をぼかした背景の上に全体を置く。
 */
async function toCoverJpeg(input: Buffer, w: number, h: number): Promise<Buffer> {
  // 中間形式は PNG に固定する（指定しないと入力と同じ形式で再圧縮され、avif は遅い）
  const base = await sharp(input)
    .rotate()
    .flatten({ background: "#FFFFFF" })
    .png({ compressionLevel: 1 })
    .toBuffer({ resolveWithObject: true });
  const isWide = base.info.width / base.info.height > (w / h) * WIDE_IMAGE_RATIO;
  const source = () => sharp(base.data);

  if (!isWide) {
    return source().resize(w, h, { fit: "cover" }).jpeg({ quality: 86 }).toBuffer();
  }
  const [background, foreground] = await Promise.all([
    source().resize(w, h, { fit: "cover" }).blur(14).modulate({ brightness: 0.55 }).toBuffer(),
    source().resize(w, h, { fit: "inside" }).toBuffer(),
  ]);
  return sharp(background).composite([{ input: foreground, gravity: "center" }]).jpeg({ quality: 86 }).toBuffer();
}

/** 表紙画像を枠の大きさの data URI にして渡す（取得・変換に失敗したら null → 文字だけのカードにする） */
export async function loadCoverDataUri(
  url: string | null,
  box: { w: number; h: number },
): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": OGP_BROWSER_UA, Accept: "image/jpeg,image/png,image/*;q=0.8" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    // SVG は変換対象にしない。形式の細かい判定は sharp に任せる
    if (type === "image/svg+xml") return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 512 || buf.byteLength > 8 * 1024 * 1024) return null;
    const jpeg = await toCoverJpeg(Buffer.from(buf), box.w, box.h);
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
}

/** 生成に失敗したときの代替（サイト共通の OGP 画像） */
export async function fallbackOgpResponse(): Promise<Response> {
  const res = await fetch(new URL("/ogp.jpg", process.env.NEXT_PUBLIC_SITE_URL || "https://synapse-galaxy.vercel.app"));
  return new Response(await res.arrayBuffer(), { headers: { "Content-Type": "image/jpeg" } });
}

export function clipText(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
