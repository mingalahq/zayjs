import { Button } from "@zay/ui";
import Link from "next/link";

export default function StorefrontNotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 py-16 text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-neutral-400">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950">
        Page not found
      </h1>
      <p className="mt-2 text-sm text-neutral-500">
        The item or page you are looking for is no longer available.
      </p>
      <div className="mt-6">
        <Link href="/">
          <Button>Back to shop</Button>
        </Link>
      </div>
    </main>
  );
}
