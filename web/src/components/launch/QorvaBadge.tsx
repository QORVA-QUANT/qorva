import { LogoMark } from "@/components/site/LogoMark";

/** The mark a token launched from QORVA carries: on its cards ("QORVA") and its page ("Launched on QORVA"). */
export function QorvaBadge({ long = false }: { long?: boolean }) {
  return (
    <span className="qbadge" data-long={long ? "" : undefined} title="Launched from QORVA">
      <span className="qbadge-mark" aria-hidden="true">
        <LogoMark size={long ? 15 : 13} />
      </span>
      {long ? (
        <>
          Launched on <b>QORVA</b>
        </>
      ) : (
        <b>QORVA</b>
      )}
    </span>
  );
}
