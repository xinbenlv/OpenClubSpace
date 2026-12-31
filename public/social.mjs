export const emojis = Object.freeze(['👏','❤️','😂','🔥','👍','🎉','😮','💯','🤔','👋','🥹','🙌'])

// Match the nickname input's maxlength. Never copy role or room fields from the editor.
export function profileFields(data) {
  if (typeof data?.name !== 'string' || data.name.length > 16 ||
      !Number.isInteger(data.avatar) || data.avatar < 0 || data.avatar >= 28) return null
  const name = data.name.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,'').trim()
  return name ? {name,avatar:data.avatar} : null
}

export function createReactions(people, ignored) {
  // Budget belongs to the authenticated participant, independent of the chosen target.
  const next = new WeakMap()
  return (from, data, stage, now=performance.now()) => {
    const sender = people.get(from), target = data?.target
    if (!sender || ignored.has(from) || !people.has(target) || ignored.has(target) ||
        (target !== from && !stage.includes(target)) || !emojis.includes(data.emoji)) return null
    // Allow a burst of three and replenish one reaction every half second.
    const at = Math.max(now,next.get(sender) ?? now)
    if (at > now + 1000) return null
    next.set(sender,at + 500)
    return {from,target,emoji:data.emoji}
  }
}
