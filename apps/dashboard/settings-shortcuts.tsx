import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Bot,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  ListChecks,
  Palette,
} from "lucide-react";
import "./settings-shortcuts.css";

const shortcuts = [
  ["Help centre", "Search the illustrated guide", BookOpen, "help", "sky"],
  [
    "Guided setup",
    "Finish your setup checklist",
    ListChecks,
    "Guided setup",
    "mint",
  ],
  [
    "System Health",
    "Check services and backups",
    Activity,
    "System Health",
    "teal",
  ],
  [
    "Appearance",
    "Adjust theme and background",
    Palette,
    "appearance",
    "violet",
  ],
  [
    "Manage agent skills",
    "Configure how agents assess enquiries",
    Bot,
    "Skills",
    "violet",
  ],
  [
    "Sales & approvals",
    "Review quotes and approval rules",
    ClipboardCheck,
    "Sales",
    "amber",
  ],
  [
    "Stripe settings & invoices",
    "Manage billing and payments",
    CreditCard,
    "Invoices",
    "sky",
  ],
] as const;

export function SettingsShortcuts({
  go,
  editAppearance,
}: {
  go: (destination: string) => void;
  editAppearance: () => void;
}) {
  return (
    <div className="settings-hub" role="group" aria-label="Settings shortcuts">
      <div className="settings-grid">
        {shortcuts.map(([label, description, Icon, target, tone]) => {
          const Arrow = target === "help" ? ArrowUpRight : ChevronRight;
          const content = (
            <>
              <span className="shortcut-icon" data-tone={tone}>
                <Icon aria-hidden="true" />
              </span>
              <span className="shortcut-text">
                <strong>{label}</strong>
                <small>{description}</small>
              </span>
              <Arrow className="shortcut-arrow" aria-hidden="true" />
            </>
          );
          return target === "help" ? (
            <a
              key={target}
              className="settings-shortcut"
              href="/help/index.html"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Help centre (opens in a new tab)"
            >
              {content}
            </a>
          ) : (
            <button
              key={target}
              className="settings-shortcut"
              type="button"
              aria-label={label}
              aria-haspopup={target === "appearance" ? "dialog" : undefined}
              onClick={
                target === "appearance" ? editAppearance : () => go(target)
              }
            >
              {content}
            </button>
          );
        })}
      </div>
    </div>
  );
}
