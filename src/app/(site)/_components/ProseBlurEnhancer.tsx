"use client";

import { useEffect, useRef } from "react";
import {
  buildBlurredMediaPreviewUrl,
  buildProtectedMediaOriginalUrl,
} from "@/lib/media-blur";
import { useVisitorAuth } from "./VisitorAuthContext";

/**
 * Progressively enhances SSR-rendered `<img data-folio-blur="1" data-folio-blur-id="...">`
 * elements inside Markdown `.prose` containers with click-to-reveal (authenticated)
 * or login-prompt (unauthenticated) overlays.
 */
export function useProseBlurEnhancer(containerId: string) {
  const { authLoaded, isSignedIn, ensureLoaded, refresh, openLoginModal } =
    useVisitorAuth();

  const authStateRef = useRef({ authLoaded, isSignedIn });
  const restoreCallbacksRef = useRef<Set<() => void>>(new Set());
  useEffect(() => {
    authStateRef.current = { authLoaded, isSignedIn };
  }, [authLoaded, isSignedIn]);

  // Keep overlay label text synchronized and re-blur revealed prose images on logout
  useEffect(() => {
    if (authLoaded && !isSignedIn) {
      for (const restore of restoreCallbacksRef.current) {
        restore();
      }
    }
    const root = document.getElementById(containerId);
    if (!root) return;
    const frames = root.querySelectorAll<HTMLElement>(".folio-blur-frame[data-prose-blur='1']");
    frames.forEach((frame) => {
      const label = frame.querySelector<HTMLElement>(".folio-blur-pill-text");
      const subhint = frame.querySelector<HTMLElement>(".folio-blur-subhint");
      const overlay = frame.querySelector<HTMLButtonElement>(".folio-blur-overlay");
      if (overlay?.dataset.loading === "1") return;
      if (label) {
        label.textContent = isSignedIn ? "点击查看原图" : "登录后查看";
      }
      if (subhint) {
        subhint.textContent = isSignedIn
          ? "默认模糊保护 · 手动点击去除模糊"
          : "隐私模糊保护 · 仅登录用户可见";
      }
      if (overlay) {
        overlay.setAttribute(
          "aria-label",
          isSignedIn ? "点击去除模糊查看原图" : "登录后查看受保护图片",
        );
      }
    });
  }, [containerId, authLoaded, isSignedIn]);

  useEffect(() => {
    const root = document.getElementById(containerId);
    if (!root) return;

    const cleanups: Array<() => void> = [];
    let authChecked = false;

    const enhanceImg = (img: HTMLImageElement) => {
      if (img.dataset.folioBlurEnhanced === "1") return;
      const mediaId = Number(img.dataset.folioBlurId);
      if (!Number.isInteger(mediaId) || mediaId <= 0) return;

      if (!authChecked) {
        authChecked = true;
        void ensureLoaded();
      }

      img.dataset.folioBlurEnhanced = "1";
      img.dataset.folioRevealed = "0";

      const blurUrl = buildBlurredMediaPreviewUrl(mediaId);
      const fullUrl = buildProtectedMediaOriginalUrl(mediaId);
      let activeObjectUrl: string | null = null;
      let loading = false;

      const frame = document.createElement("span");
      frame.className = "folio-blur-frame is-blurred prose-blur-frame";
      frame.dataset.proseBlur = "1";
      frame.dataset.folioBlurState = "blurred";

      const parent = img.parentNode;
      if (!parent) return;
      parent.insertBefore(frame, img);
      frame.appendChild(img);

      const overlay = document.createElement("button");
      overlay.type = "button";
      overlay.className = "folio-blur-overlay";
      const currentSignedIn = authStateRef.current.isSignedIn;
      overlay.setAttribute(
        "aria-label",
        currentSignedIn ? "点击去除模糊查看原图" : "登录后查看受保护图片",
      );

      const pill = document.createElement("span");
      pill.className = "folio-blur-pill";

      const label = document.createElement("span");
      label.className = "folio-blur-pill-text";
      label.textContent = currentSignedIn ? "点击查看原图" : "登录后查看";

      pill.appendChild(label);

      const subhint = document.createElement("span");
      subhint.className = "folio-blur-subhint";
      subhint.textContent = currentSignedIn
        ? "默认模糊保护 · 手动点击去除模糊"
        : "隐私模糊保护 · 仅登录用户可见";

      overlay.appendChild(pill);
      overlay.appendChild(subhint);
      frame.appendChild(overlay);

      const rehideBtn = document.createElement("button");
      rehideBtn.type = "button";
      rehideBtn.className = "folio-blur-rehide";
      rehideBtn.textContent = "恢复模糊";
      rehideBtn.title = "恢复模糊保护";
      rehideBtn.hidden = true;
      frame.appendChild(rehideBtn);

      const restoreBlur = (e?: Event) => {
        e?.preventDefault();
        e?.stopPropagation();
        img.dataset.folioRevealed = "0";
        img.classList.add("folio-blur-img");
        img.src = blurUrl;
        frame.classList.remove("is-revealed");
        frame.classList.add("is-blurred");
        frame.dataset.folioBlurState = "blurred";
        overlay.hidden = false;
        rehideBtn.hidden = true;
        if (activeObjectUrl) {
          URL.revokeObjectURL(activeObjectUrl);
          activeObjectUrl = null;
        }
      };

      let activeController: AbortController | null = null;
      let disposed = false;

      const handleReveal = async (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        if (disposed || loading || img.dataset.folioRevealed === "1") return;

        const signedInNow = authStateRef.current.authLoaded
          ? authStateRef.current.isSignedIn
          : (await ensureLoaded()).isSignedIn;

        if (disposed) return;

        if (!signedInNow) {
          openLoginModal("该图片已开启隐私模糊保护，请登录后手动点击查看原图。");
          return;
        }

        loading = true;
        overlay.disabled = true;
        overlay.dataset.loading = "1";
        label.textContent = "正在加载原图…";

        const controller = new AbortController();
        activeController?.abort();
        activeController = controller;

        try {
          const res = await fetch(fullUrl, {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (disposed || controller.signal.aborted) return;
          if (res.status === 401) {
            await refresh();
            if (!disposed) {
              openLoginModal("登录状态已过期，请重新登录后点击查看原图。");
              label.textContent = "登录后查看";
            }
            return;
          }
          if (!res.ok) {
            label.textContent = "加载失败，点击重试";
            return;
          }
          const blob = await res.blob();
          if (disposed || controller.signal.aborted) return;
          if (activeObjectUrl) {
            URL.revokeObjectURL(activeObjectUrl);
          }
          activeObjectUrl = URL.createObjectURL(blob);
          img.src = activeObjectUrl;
          img.classList.remove("folio-blur-img");
          img.dataset.folioRevealed = "1";
          frame.classList.remove("is-blurred");
          frame.classList.add("is-revealed");
          frame.dataset.folioBlurState = "revealed";
          overlay.hidden = true;
          rehideBtn.hidden = false;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (!disposed) {
            label.textContent = "网络异常，点击重试";
          }
        } finally {
          if (activeController === controller) {
            activeController = null;
          }
          loading = false;
          if (!disposed) {
            overlay.disabled = false;
            delete overlay.dataset.loading;
          }
        }
      };

      const onOverlayClick = (e: Event) => {
        void handleReveal(e);
      };
      const onImgClick = (e: Event) => {
        if (img.dataset.folioRevealed !== "1") {
          void handleReveal(e);
        }
      };

      overlay.addEventListener("click", onOverlayClick);
      img.addEventListener("click", onImgClick);
      rehideBtn.addEventListener("click", restoreBlur);
      const restoreSet = restoreCallbacksRef.current;
      restoreSet.add(restoreBlur);

      cleanups.push(() => {
        disposed = true;
        restoreSet.delete(restoreBlur);
        activeController?.abort();
        activeController = null;
        overlay.removeEventListener("click", onOverlayClick);
        img.removeEventListener("click", onImgClick);
        rehideBtn.removeEventListener("click", restoreBlur);
        if (activeObjectUrl) {
          URL.revokeObjectURL(activeObjectUrl);
          activeObjectUrl = null;
        }
        img.src = blurUrl;
        img.classList.add("folio-blur-img");
        delete img.dataset.folioBlurEnhanced;
        delete img.dataset.folioRevealed;
        if (frame.parentNode) {
          frame.parentNode.insertBefore(img, frame);
          frame.remove();
        }
      });
    };

    const scanAndEnhance = () => {
      const imgs = root.querySelectorAll<HTMLImageElement>(
        'img[data-folio-blur="1"]:not([data-folio-blur-enhanced="1"])',
      );
      imgs.forEach(enhanceImg);
    };

    scanAndEnhance();

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.addedNodes.length > 0) {
          scanAndEnhance();
          return;
        }
      }
    });
    observer.observe(root, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      for (const fn of cleanups) {
        fn();
      }
    };
  }, [containerId, ensureLoaded, openLoginModal, refresh]);
}

export function ProseBlurEnhancer({ containerId }: { containerId: string }) {
  useProseBlurEnhancer(containerId);
  return null;
}
