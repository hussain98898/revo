// Run by the build on GitHub, and only when the Apple signing secrets are set (see the workflow file).
// It turns the Mac build from "no certificate" into "signed with the Developer ID certificate and checked by Apple",
// so the app opens on any Mac with no notice. It changes package.json in the build's own copy only, never in the repository.
// Without the secrets this file is not run and the build stays exactly as before.
const fs = require('fs'); const path = require('path');
const file = path.join(__dirname, '..', 'package.json');
const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
const mac = pkg.build.mac;
delete mac.identity;                                    // the identity comes from the certificate given in CSC_LINK
mac.hardenedRuntime = true;                             // Apple's check refuses an app without it
mac.notarize = true;                                    // send the app to Apple and attach the answer to it
mac.entitlements = 'build/entitlements.mac.plist';
mac.entitlementsInherit = 'build/entitlements.mac.plist';
fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
console.log('Mac signing is on for this build: Developer ID certificate, hardened runtime, Apple check.');
