// Script metadata only. Rendering clothing belongs to the game module.
export function extend({ action, args }, player) {
  if (action === 'equipWeapon' && Array.isArray(args) && args.length === 1 &&
      ['p_mast_a_v1', 'rev_alf_a_v1', 'smg_trench_a_v1', 'sg_barker_a_v1'].includes(args[0])) {
    return { ...player, weapon: args[0] }
  }
  if (action !== 'setOutfit' || !Array.isArray(args) || args.length !== 1 ||
      typeof args[0] !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(args[0])) {
    throw new Error('Invalid outfit command')
  }
  return { ...player, outfit: args[0] }
}
