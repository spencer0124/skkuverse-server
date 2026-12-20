export function logText(call: readonly unknown[] | undefined): string {
  if (!call) return "";
  const [fields, message] = call;
  const parts: string[] = typeof message === "string" ? [message] : [];
  if (fields && typeof fields === "object") {
    for (const value of Object.values(fields)) {
      if (Array.isArray(value)) parts.push(...value.map(String));
      else if (typeof value === "string" || typeof value === "number") parts.push(String(value));
    }
  }
  return parts.join("; ");
}
