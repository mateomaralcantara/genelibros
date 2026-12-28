// Saldo de créditos del usuario, solo si a su cuenta se le descuentan.

import { useCallback, useEffect, useState } from "react";
import { getMyCreditStatus, type CreditStatus } from "../data/paymentsRepo";

export function useCreditStatus(enabled: boolean): { status: CreditStatus | null; refresh: () => void } {
  const [status, setStatus] = useState<CreditStatus | null>(null);
  const refresh = useCallback(() => {
    if (!enabled) return setStatus(null);
    getMyCreditStatus().then(setStatus).catch(() => undefined);
  }, [enabled]);
  useEffect(refresh, [refresh]);
  return { status: status?.metered ? status : null, refresh };
}
