// The Clips a frame played, each at its time then: as the Timeline kept them with the frame, else (a frame kept before it
// kept them, or loaded from a Recording) its readout's
export const playedAt = (h, s) => h.played(s) ?? h.readout(s)?.clips ?? [];
