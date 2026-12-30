// Browser keys identify a profile across matches. A room's seat token is separate.
export async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value.toLowerCase()));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

export function playerId(key) {
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/i.test(key)) return null;
  return digest('player:' + key);
}

// Private-room nicknames never become public, even for a first-time winner.
export function alias(player) {
  const colors = ['Mint', 'Coral', 'Gold', 'Plum', 'Sky', 'Ruby', 'Teal', 'Lime',
    'Lilac', 'Rose', 'Amber', 'Jade', 'Indigo', 'Aqua', 'Peach', 'Snow'];
  const animals = ['Fox', 'Owl', 'Koala', 'Bear', 'Tiger', 'Otter', 'Cat', 'Bee',
    'Panda', 'Puma', 'Lynx', 'Gecko', 'Kite', 'Bunny', 'Moth', 'Frog'];
  const bytes = atob(player);
  const number = (256 * bytes.charCodeAt(1) + bytes.charCodeAt(2)) % 1000;
  return colors[bytes.charCodeAt(0) >> 4] + animals[bytes.charCodeAt(0) & 15] + ' ' +
    String(number).padStart(3, '0');
}
