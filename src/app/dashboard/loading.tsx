export default function DashboardLoading() {
  return (
    <div aria-label="Loading page" className="m3-loading-track" role="status">
      <span aria-hidden="true" className="m3-loading-indicator" />
      <span className="sr-only">Loading page</span>
    </div>
  );
}
