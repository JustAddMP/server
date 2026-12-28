export default function setup(server) {
  server.on('playerConnect', player => {
    player.sendMessage('Hi \u{1f389}')
    player.setHealth(75)
    player.extension('setOutfit', 'coat_2')
  })
  server.on('playerDeath', player => player.respawn())
  server.on('playerUpdate', player => player.setHealth(player.seq % 100))
}
