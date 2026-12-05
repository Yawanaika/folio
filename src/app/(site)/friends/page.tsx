import type { Metadata } from "next";
import { getFriendsService, type FriendLinkDto } from "@/server/modules/friends";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "友链",
  description: "邻里书房与常去的独立站点",
};

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export default function FriendsPage() {
  const items = getFriendsService().listPublic();

  const grouped = new Map<string, FriendLinkDto[]>();
  for (const item of items) {
    const key = item.category || "友邻";
    const list = grouped.get(key) ?? [];
    list.push(item);
    grouped.set(key, list);
  }

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <h1 className="page-title">邻里书房</h1>
        <p className="page-desc">
          同在互联网一隅认真写作的朋友与独立站点，共收录 {items.length} 位邻里。
        </p>
      </header>

      {items.length === 0 ? (
        <div className="empty-sheet">
          友链名录尚在整理中，可在管理后台「友链」页面添加常去的站点。
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 40 }}>
          {[...grouped.entries()].map(([groupName, groupItems]) => (
            <section key={groupName}>
              <h2 className="section-heading">
                <span>{groupName}</span>
                <span className="section-more">{groupItems.length}</span>
              </h2>
              <div className="friends-grid">
                {groupItems.map((friend) => (
                  <a
                    key={friend.id}
                    href={friend.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="friend-card"
                  >
                    <div className="friend-avatar-box">
                      {friend.avatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={friend.avatar}
                          alt={friend.name}
                          loading="lazy"
                        />
                      ) : (
                        <span className="friend-monogram">
                          {friend.name.slice(0, 1)}
                        </span>
                      )}
                    </div>
                    <div className="friend-body">
                      <div className="friend-name-row">
                        <span className="friend-name">{friend.name}</span>
                        <span className="friend-host">
                          {hostnameOf(friend.url)} ↗
                        </span>
                      </div>
                      {friend.description ? (
                        <p className="friend-desc">{friend.description}</p>
                      ) : null}
                    </div>
                  </a>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
