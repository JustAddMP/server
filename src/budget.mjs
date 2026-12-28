// A connection gets a small command burst. Movement has its own budget.
export function commandBudget(clock = () => performance.now()) {
  let tokens = 8, last = clock()
  return () => {
    const now = clock()
    tokens = Math.min(8, tokens + (now - last) / 250)
    last = now
    if (tokens < 1) return false
    --tokens
    return true
  }
}
