/**
 * Freebie banner — shown when the freebie is unlocked.
 *
 * B6: verbatim copy from legacy cart.html:537-544. Non-applicable renders
 * NOTHING (legacy toggles d-none; the summary freebie progress box carries
 * the remaining-amount messaging instead).
 */

interface CartFreebieBannerProps {
  applicable: boolean;
}

export default function CartFreebieBanner({ applicable }: CartFreebieBannerProps) {
  if (!applicable) {
    return null;
  }

  return (
    <div className="mt-3">
      <div className="cart-freebie-banner">
        <i className="bi bi-gift-fill me-2"></i>
        <strong>Freebie unlocked!</strong>{" "}
        You&apos;ll receive free Curry Leaves &amp; Coriander with your order
        (applied automatically at checkout).
      </div>
    </div>
  );
}