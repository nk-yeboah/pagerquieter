import Link from "next/link";

export default function NotFound() {
  return (
    <div className="panel mx-auto max-w-lg px-6 py-14 text-center">
      <p className="mono text-[11px] text-fog">404 · page not found</p>
      <h1 className="mt-2 text-[22px] font-semibold tracking-tight text-chalk">That page is not in this console</h1>
      <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-relaxed text-fog">
        This address is not part of the demo console — it may have been removed by a demo reset, or the link was
        mistyped. The on-call overview always has the current state.
      </p>
      <div className="mt-5 flex justify-center gap-2">
        <Link href="/" className="btn btn-primary">
          Back to on-call
        </Link>
        <Link href="/alerts" className="btn">
          Alert feed
        </Link>
      </div>
    </div>
  );
}
