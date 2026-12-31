# What does the published evidence support?

## Ten people have used a full audio mesh in a prototype

On [page 3 of the MIT GroupLoop paper](https://resenv.media.mit.edu/pubs/papers/GroupLoop_NIME_2015.pdf#page=3), the authors reported no observable performance degradation with ten users in a full mesh. They did not report the distribution of mouth-to-ear delays for ten mobile users on different carriers.

An [early KTH experiment](https://www.kth.se/social/files/56143db5f2765422ae79942c/WebRTC.pdf#page=11) used two computers and multiple tabs. A low-end laptop reached full CPU utilization at seven participants. Neither experiment establishes how many connections a modern phone can sustain.

## Two seconds is a warning threshold for a ten-person conversation

[ITU-T G.114](https://www.itu.int/dms_pubrec/itu-t/rec/g/T-REC-G.114-200305-P%21%21SUM-HTM-E.htm) recommends a one-way delay of at most 400 ms for general network planning. Interactive tasks can suffer at shorter delays. The simulation compares deadlines of 400 ms and two seconds.

The [Opus RTP specification](https://www.rfc-editor.org/rfc/rfc7587.html#section-3.1.1) gives reference bitrate ranges for speech with 20 ms frames. The simulation uses those bitrates without running a codec.

## Field trials have used multiple trees and repairs across paths

[Stanford's SPPM design](https://web.stanford.edu/~bgirod/pdfs/BaccichetPacketVideo2007.pdf#page=3) alternates packets across complementary distribution trees. The authors of a [field report](https://web.stanford.edu/~bgirod/pdfs/Noh_PV2009.pdf#page=3) used eight trees and reported transmission delays below five seconds. The system also used a browser plug-in, a session manager and dedicated supernodes. The studies leave open whether browsers alone can meet the target for 10,000 listeners without dedicated relays.

## Production systems combine browser cooperation with external services

[PeerTube's stress test](https://joinpeertube.org/news/stress-test-2023) used 1,000 Chrome instances with separate public IPv6 addresses. Standard live streams had about 30 seconds of delay. The HTTP origin continued to serve the stream. [Microsoft eCDN](https://learn.microsoft.com/en-us/ecdn/technical-documentation/technical-overview) exchanges resources over WebRTC data channels and also uses backend discovery and HTTP.

## Measurements from one network do not establish national connection rates

The [fybrrStream study in India (page 7)](https://arxiv.org/pdf/2105.07558#page=7) covered 56 participants and one source across 3G, 4G, Wi-Fi and wired connections. The researchers used a university TURN server when direct connections failed. Time from joining to receiving the stream measures a different interval from mouth-to-ear delay. These results cannot calibrate direct connection rates for China or India.

## Participant relays and network relays solve different problems

A participant can forward data over two existing connections. If someone cannot reach any participant, they need another usable transport or a relay that can reach both endpoints. The [WebRTC transport specification](https://www.rfc-editor.org/rfc/rfc8835.html#section-3.4) covers ICE, TURN, address families and options when networks restrict UDP. TURN carries audio traffic. Measure signaling, STUN address discovery and media forwarding separately.

These sources document mechanisms, precedents and limitations. The simulations assume values for packet loss, upload capacity, network mix, volunteer participation and outage duration. The experiments do not reproduce any paper's full protocol.
