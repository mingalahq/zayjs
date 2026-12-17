export function SiteFooter() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className=" w-full border-t border-fd-border bg-fd-background">
      <div className="flex w-full flex-col items-center justify-between gap-5 px-8 py-8 text-sm text-fd-muted-foreground sm:flex-row">
        <p>© {currentYear} ZayJS. All Rights Reserved.</p>
        <div className="flex items-center gap-5">
          <a
            href="https://discord.gg/6zTwhCj8FD"
            target="_blank"
            rel="noreferrer"
            aria-label="Join the ZayJS Discord community"
            className="text-fd-muted-foreground transition hover:text-fd-foreground"
          >
            <span className="sr-only">Discord</span>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="h-5 w-5"
            >
              <path d="M19.54 5.34A16.9 16.9 0 0 0 15.35 4l-.18.37-.28.57a15.55 15.55 0 0 0-5.78 0l-.46-.94A16.9 16.9 0 0 0 4.46 5.34C2.26 8.63 1.65 11.82 1.92 14.96a16.7 16.7 0 0 0 5.04 2.56l1.23-1.69a10.7 10.7 0 0 1-1.93-.93l.47-.37a11.98 11.98 0 0 0 10.54 0l.47.37c-.62.36-1.26.67-1.93.93l1.23 1.69a16.7 16.7 0 0 0 5.04-2.56c.32-3.64-.55-6.8-2.54-9.62ZM8.71 13.42c-.96 0-1.74-.88-1.74-1.96 0-1.08.76-1.96 1.74-1.96.99 0 1.76.89 1.74 1.96 0 1.08-.75 1.96-1.74 1.96Zm6.58 0c-.96 0-1.74-.88-1.74-1.96 0-1.08.76-1.96 1.74-1.96.99 0 1.76.89 1.74 1.96 0 1.08-.75 1.96-1.74 1.96Z" />
            </svg>
          </a>
          <a
            href="https://github.com/mingalahq/zayjs"
            target="_blank"
            rel="noreferrer"
            aria-label="View ZayJS on GitHub"
            className="text-fd-muted-foreground transition hover:text-fd-foreground"
          >
            <span className="sr-only">GitHub</span>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="h-5 w-5"
            >
              <path d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.009-.866-.013-1.7-2.782.604-3.369-1.342-3.369-1.342-.454-1.154-1.11-1.462-1.11-1.462-.908-.62.069-.607.069-.607 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.831.092-.646.35-1.086.636-1.336-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.578 9.578 0 0 1 12 6.836c.85.004 1.705.114 2.504.336 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.202 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.744 0 .267.18.578.688.48A10.02 10.02 0 0 0 22 12c0-5.523-4.477-10-10-10Z" />
            </svg>
          </a>
        </div>
      </div>
    </footer>
  );
}
