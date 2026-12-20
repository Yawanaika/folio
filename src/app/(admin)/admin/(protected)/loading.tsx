export default function AdminLoading() {
  return (
    <div aria-busy="true" aria-live="polite" aria-label="后台加载中">
      <div className="admin-header">
        <div>
          <div className="admin-skeleton-bar" style={{ width: 140, height: 24 }} />
          <div
            className="admin-skeleton-bar"
            style={{ width: 260, height: 14, marginTop: 10 }}
          />
        </div>
      </div>
      <div className="admin-card">
        <div className="admin-skeleton-bar" style={{ width: "45%", height: 16 }} />
        <div
          className="admin-skeleton-bar"
          style={{ width: "100%", height: 14, marginTop: 14 }}
        />
        <div
          className="admin-skeleton-bar"
          style={{ width: "85%", height: 14, marginTop: 10 }}
        />
      </div>
    </div>
  );
}
