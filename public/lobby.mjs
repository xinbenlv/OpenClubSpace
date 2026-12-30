// Reserved public rendezvous. Only the literal #lobby route selects this mode.
// No private invitation, role log, owner or mixer exists for the lobby.
export const lobby=Object.freeze({room:'earshot-public-lobby-v1'.padEnd(43,'_'),n:'public-v1'})
export const lobbyLimit=10

export function lobbyState(ids) {
  const stage=Array.from(ids)
  return {stage,speakers:stage,cohosts:[],invites:[],host:null}
}
