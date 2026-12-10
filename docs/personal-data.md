# Personal data

Some of what Aya keeps shows people or their homes. Any export, package, share link or sync target must list which of
these it would include, say so plainly in its dialog, and leave each out unless the person turns it on.

| Kind | Where it lives |
|---|---|
| Recorded video | Takes' footage, every camera's (`media/`) |
| Edit-mode references | Pictures and video used as references while editing |
| Room pictures | What a calibrated camera keeps of its view of the room (`aya:mocap-cameras` on the device) |
| Room landmarks | Corners of the surroundings the cameras mapped, kept with the calibration |

Add a new kind here when Aya starts keeping one, so every exporter reads the same list.
