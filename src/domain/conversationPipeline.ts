export const conversationStages = {
  inquiry: "Consulta",
  quoting: "Cotizando",
  awaiting_payment: "Esperando pago",
  paused: "En pausa",
  lost: "No continuó",
} as const;
export function pipelineIdentity(channel: unknown, sender: unknown) {
  return (
    (channel === "instagram" || channel === "whatsapp") &&
    typeof sender === "string" &&
    /^\d{1,32}$/.test(sender)
  );
}
export function parsePipeline(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const b = value as Record<string, unknown>;
  if (
    !pipelineIdentity(b.channel, b.sender) ||
    typeof b.stage !== "string" ||
    !Object.hasOwn(conversationStages, b.stage) ||
    typeof b.note !== "string" ||
    b.note.trim().length > 1000 ||
    !Number.isSafeInteger(b.revision) ||
    Number(b.revision) < 0
  )
    return null;
  const extended = Object.hasOwn(b, "assignedTo") || Object.hasOwn(b, "followUpAt");
  if (
    extended &&
    ((b.assignedTo !== null &&
      (typeof b.assignedTo !== "string" || !/^user_[A-Za-z0-9]{1,150}$/.test(b.assignedTo))) ||
      (b.followUpAt !== null &&
        (typeof b.followUpAt !== "string" ||
          b.followUpAt.length > 64 ||
          !Number.isFinite(Date.parse(b.followUpAt)))))
  )
    return null;
  return {
    channel: b.channel as "instagram" | "whatsapp",
    sender: b.sender as string,
    stage: b.stage as keyof typeof conversationStages,
    note: b.note.trim(),
    revision: Number(b.revision),
    ...(extended
      ? {
          assignedTo: b.assignedTo as string | null,
          followUpAt: b.followUpAt === null ? null : new Date(b.followUpAt as string).toISOString(),
        }
      : {}),
  };
}
