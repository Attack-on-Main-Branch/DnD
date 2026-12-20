import { ButtonContent } from "@/app/components/ui/button";
import { EDITING_CARD_CLASSES } from "@/app/components/ui/field-styles";
import { surfaceClasses } from "@/app/components/ui/surface";

export default function FeatureCard({
  feature,
  onRemove,
  onEdit,
  editing = false,
  disabled = false,
}) {
  return (
    <div
      data-tooltip={feature.description}
      data-tooltip-title={feature.name}
      data-tooltip-variant="desktop"
      tabIndex={onEdit || onRemove ? undefined : 0}
      className="group/feature rounded-lg"
    >
      <div
        className={surfaceClasses({
          variant: "plain",
          className:
            "flex items-center gap-2 rounded-lg border-gold/20 px-2.5 py-2 " +
            "transition duration-300 group-hover/feature:border-gold/45 " +
            (editing ? EDITING_CARD_CLASSES : ""),
        })}
      >
        <p className="min-w-0 flex-1 truncate font-display text-xs tracking-wide text-ink/85 max-sm:text-sm">
          {feature.name}
        </p>

        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            disabled={disabled}
            aria-pressed={editing}
            aria-label={`Edit ${feature.name}`}
            className={`inline-flex items-center justify-center shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 font-display text-[0.75rem] tracking-wide transition-colors duration-300 hover:text-gold disabled:cursor-not-allowed disabled:text-ink/25 max-sm:min-h-11 max-sm:min-w-11 ${
              editing ? "text-gold" : "text-ink/50"
            }`}
          >
            <ButtonContent>Edit</ButtonContent>
          </button>
        )}

        {onRemove && (
          /* The dashboard's Retire and Delete: ink at rest, red under the
             pointer, so the warning arrives when the click is about to. */
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            aria-label={`Remove ${feature.name}`}
            className="inline-flex items-center justify-center shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 font-display text-[0.75rem] tracking-wide text-ink/50 transition-colors duration-300 hover:text-red-500 disabled:cursor-not-allowed disabled:text-ink/25 max-sm:min-h-11 max-sm:min-w-11"
          >
            <ButtonContent>Remove</ButtonContent>
          </button>
        )}
      </div>

      <span
        className={surfaceClasses({
          variant: "solid",
          className:
            "mt-2 block rounded-lg border-gold/35 px-2.5 py-2 font-sans text-[0.7rem] leading-relaxed wrap-anywhere whitespace-pre-wrap text-ink/80 sm:sr-only",
        })}
      >
        {feature.description}
      </span>
    </div>
  );
}
