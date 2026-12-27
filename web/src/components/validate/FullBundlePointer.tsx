/** Points to the plugin, which makes the full set of files. */
export default function FullBundlePointer() {
  const code = "font-mono text-[0.72rem]";
  return (
    <p className="font-sans text-xs leading-relaxed max-w-md" style={{ color: "var(--text-secondary)" }}>
      Want more? Run <code className={code}>/proveit</code> in{" "}
      <a
        href="https://claude.com/claude-code"
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2"
      >
        Claude Code
      </a>{" "}
      for the full version. It adds a slide deck, <code className={code}>spec.md</code>,{" "}
      <code className={code}>design-brief.md</code> and ready-to-paste Claude Design prompts.
    </p>
  );
}
