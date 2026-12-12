"use client";

import { useEffect, useState } from "react";

interface PostEngagementProps {
  slug: string;
  initialLikes: number;
}

export function PostEngagement({ slug, initialLikes }: PostEngagementProps) {
  const [likes, setLikes] = useState(initialLikes);
  const [liked, setLiked] = useState(false);
  const [busy, setBusy] = useState(false);

  // Delayed view tracking avoids counting Next.js <Link prefetch> requests.
  useEffect(() => {
    let cancelled = false;
    const viewTimer = setTimeout(() => {
      void fetch(`/api/posts/${encodeURIComponent(slug)}/view`, {
        method: "POST",
        credentials: "same-origin",
      }).catch(() => {});
    }, 1500);

    void fetch(`/api/posts/${encodeURIComponent(slug)}/like`, {
      method: "GET",
      credentials: "same-origin",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { likes?: number; liked?: boolean } | null) => {
        if (!cancelled && data && typeof data.likes === "number") {
          setLikes(data.likes);
          setLiked(Boolean(data.liked));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      clearTimeout(viewTimer);
    };
  }, [slug]);

  async function toggleLike() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(slug)}/like`, {
        method: liked ? "DELETE" : "POST",
        credentials: "same-origin",
      });
      if (res.ok) {
        const data = (await res.json()) as { likes: number; liked: boolean };
        setLikes(data.likes);
        setLiked(data.liked);
      }
    } catch {
      // Ignore transient network errors on like toggle
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className={`like-button${liked ? " liked" : ""}`}
      disabled={busy}
      onClick={() => void toggleLike()}
      aria-pressed={liked}
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill={liked ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
      </svg>
      <span>{liked ? "已赞赏" : "赞赏这篇"}</span>
      <span>{likes}</span>
    </button>
  );
}
