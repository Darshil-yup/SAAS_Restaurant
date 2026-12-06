// The public half of Kullina's hub-release signing key (Ed25519). The hub's updater installs only a release signed with the matching
// private key, which is kept off the repo and off every restaurant's laptop. Replacing this key means every installed hub must first be
// updated, signed with the old key, to a build that carries the new one.
export const UPDATE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA4izxGB2BXst7JHgm5KDDl5/LZEnOuVaWAc6CHz0FPBo=
-----END PUBLIC KEY-----
`;
