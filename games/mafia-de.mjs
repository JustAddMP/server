// Script metadata only. Rendering clothing belongs to the game module.
export function extend({ action, args }, player) {
  if (action !== 'setOutfit' || !Array.isArray(args) || args.length !== 1 ||
      typeof args[0] !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(args[0])) {
    throw new Error('Invalid outfit command')
  }
  return { ...player, outfit: args[0] }
}
