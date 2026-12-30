import { isIP } from 'node:net';

const inV4 = (address, prefix, bits) => {
  const number = address.split('.').reduce((value, part) => (value * 256 + Number(part)) >>> 0, 0);
  const base = prefix.split('.').reduce((value, part) => (value * 256 + Number(part)) >>> 0, 0);
  return (number >>> (32 - bits)) === (base >>> (32 - bits));
};

/** Conservative public routability policy shared by server transports. */
export function isPublicAddress(address) {
  if (isIP(address) === 4) return ![
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
    ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
    ['203.0.113.0', 24], ['224.0.0.0', 3],
  ].some(([prefix, bits]) => inV4(address, prefix, bits));
  if (isIP(address) !== 6 || address.includes('.')) return false;
  const canonical = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const parts = canonical.split(':');
  const first = parseInt(parts[0], 16);
  const second = parseInt(parts[1] || '0', 16);
  return first >= 0x2000 && first < 0x3fff && first !== 0x2002
    && !(first === 0x2001 && (second <= 0x1ff || second === 0xdb8));
}