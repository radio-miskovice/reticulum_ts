# Destination Testing TODO

## Tests Requiring Integration with Transport and Other Modules

This document lists Destination functionality that requires integration testing with Transport, Link, Packet, and other modules. These tests are separate from the standalone unit tests already implemented in `test/Destination.test.ts`.

---

## 1. Announce System (Transport Integration)

### announce()
- [ ] Create and send announce packet
- [ ] Include app_data in announces
- [ ] Use default app_data when none provided
- [ ] Path response announces (with tag)
- [ ] Ratchet keys included in announces
- [ ] Announce caching for path responses (PR_TAG_WINDOW)
- [ ] Clearing stale path response cache entries
- [ ] Announce without send (return packet only)
- [ ] Transport registration and announcement propagation
- [ ] Auto-announce on shared instance for SINGLE destinations

### setDefaultAppData() / clearDefaultAppData()
- [ ] Set Buffer as default app data
- [ ] Set function as default app data
- [ ] Default app data included in announces
- [ ] Clear default app data
- [ ] Override default with explicit app_data in announce()

---

## 2. Packet Reception (Packet & Transport Integration)

### receive()
- [ ] Receive and decrypt DATA packets
- [ ] Call packet callback on successful decryption
- [ ] Return false on decryption failure
- [ ] Handle LINKREQUEST packets
- [ ] Set packet.ratchetId correctly
- [ ] Error handling in callbacks doesn't crash

### Proof Strategy (Transport Integration)
- [ ] setProofStrategy(Prove.NONE) - no proofs sent
- [ ] setProofStrategy(Prove.ALL) - always send proofs
- [ ] setProofStrategy(Prove.APP) - callback controls proofs
- [ ] Proof generation triggered by Transport.handleData()
- [ ] Invalid proof strategy throws error

---

## 3. Link System (Link Integration)

### acceptsLinks()
- [ ] Query current acceptance state
- [ ] Set acceptance to true
- [ ] Set acceptance to false
- [ ] Links rejected when acceptLinkRequests = false

### incomingLinkRequest()
- [ ] Validate incoming link request
- [ ] Add valid link to links array
- [ ] Reject invalid link requests
- [ ] Respect acceptLinkRequests setting
- [ ] Link.validateRequest() integration

### Link Callbacks
- [ ] setLinkEstablishedCallback() - called on link establishment
- [ ] Callback receives Link instance
- [ ] Callback errors logged but don't crash
- [ ] Multiple links tracked in links array

---

## 4. Callbacks (Packet Integration)

### setPacketCallback()
- [ ] Register callback for incoming packets
- [ ] Callback receives (data, packet) parameters
- [ ] Callback called after successful decryption
- [ ] Callback errors logged but don't crash
- [ ] Callback not called on decryption failure

### setProofRequestedCallback()
- [ ] Register callback for proof requests
- [ ] Callback receives Packet parameter
- [ ] Return true to send proof
- [ ] Return false to skip proof
- [ ] Only called when proofStrategy = Prove.APP
- [ ] Callback errors logged but don't crash

---

## 5. Request/Response Handlers (RPC System)

### registerRequestHandler()
- [ ] Register handler for specific path
- [ ] Handler receives (path, data, requestId, linkId, remoteIdentity, requestedAt)
- [ ] Handler returns Buffer response
- [ ] RequestAllow.NONE - no requests accepted
- [ ] RequestAllow.ALL - all requests accepted
- [ ] RequestAllow.LIST - only allowed identities accepted
- [ ] Invalid path throws error
- [ ] Invalid response generator throws error
- [ ] Invalid request policy throws error
- [ ] autoCompress option (true/false/number)
- [ ] Multiple handlers on different paths
- [ ] Path collision handling

### deregisterRequestHandler()
- [ ] Deregister existing handler (returns true)
- [ ] Deregister non-existent handler (returns false)
- [ ] Subsequent requests fail after deregistration

---

## 6. Transport Registration & Discovery

- [ ] registerDestination() adds to Transport.destinations
- [ ] deregisterDestination() removes from Transport.destinations
- [ ] Destination appears in path table after announce
- [ ] Path requests trigger announces
- [ ] Destination reachability tracking
- [ ] Announce rate limiting

---

## 7. End-to-End Communication Scenarios

### SINGLE Destinations
- [ ] Create IN destination, announce, receive packet from OUT destination
- [ ] Encrypt with OUT destination, decrypt with IN destination
- [ ] Proof generation and validation
- [ ] Link establishment between two SINGLE destinations
- [ ] Ratchet-encrypted communication

### GROUP Destinations
- [ ] Multiple destinations share same GROUP key
- [ ] Broadcast message to group
- [ ] Receive from any group member

### PLAIN Destinations
- [ ] Unencrypted communication
- [ ] No proof generation
- [ ] No link establishment

---

## 8. Edge Cases & Error Handling

- [ ] Announce SINGLE OUT destination (should throw)
- [ ] Announce with invalid destination type
- [ ] Receive malformed packets
- [ ] Decrypt with corrupted ciphertext
- [ ] Large app_data in announces (size limits)
- [ ] Rapid announce rate limiting
- [ ] Memory cleanup on destination deregistration

---

## 9. Integration with Reticulum Configuration

- [ ] Destination respects Reticulum.storagepath
- [ ] Destination works with different announce caps
- [ ] Destination works with different MTU settings
- [ ] Multiple destinations on single Reticulum instance

---

## Notes

- Tests in sections 1-5, 6-9 require mocking or actual Transport/Link/Packet instances
- Consider creating separate test files:
  - `Destination.integration.test.ts` - Transport/Link integration
  - `Destination.rpc.test.ts` - Request/response handler system
  - `Destination.e2e.test.ts` - End-to-end communication scenarios
