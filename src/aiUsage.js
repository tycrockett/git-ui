export const monthKey = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

export const costOf = (provider, usage) =>
  ((usage?.input ?? 0) * (provider.inputPer1M ?? 0) +
    (usage?.output ?? 0) * (provider.outputPer1M ?? 0)) /
  1e6;

// A month that isn't the current one reads as zero — the rollover is a read, not a job.
const thisMonth = (provider, month) =>
  provider?.usage?.month === month
    ? provider.usage
    : { month, input: 0, output: 0, costUSD: 0 };

export const recordUsage = (providers, id, usage, now = new Date()) => {
  const month = monthKey(now);
  return providers.map((p) => {
    if (p.id !== id) return p;
    const cur = thisMonth(p, month);
    return {
      ...p,
      usage: {
        month,
        input: cur.input + (usage?.input ?? 0),
        output: cur.output + (usage?.output ?? 0),
        costUSD: cur.costUSD + costOf(p, usage),
      },
    };
  });
};

export const overBudget = (provider, now = new Date()) =>
  (provider?.budgetUSD ?? 0) > 0 &&
  thisMonth(provider, monthKey(now)).costUSD >= provider.budgetUSD;
