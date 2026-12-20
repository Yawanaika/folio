export default function SiteLoading() {
  return (
    <section
      className="standalone-page"
      aria-busy="true"
      aria-live="polite"
      aria-label="页面加载中"
    >
      <div className="site-loading-skeleton">
        <div className="site-skeleton-line short" />
        <div className="site-skeleton-line title" />
        <div className="site-skeleton-line medium" />
        <div className="site-skeleton-gap" />
        <div className="site-skeleton-line full" />
        <div className="site-skeleton-line full" />
        <div className="site-skeleton-line medium" />
      </div>
    </section>
  );
}
