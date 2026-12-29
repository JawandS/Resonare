import { countWords } from "../shared/types.ts";

export interface ReferenceStoryChapter {
  slug: string;
  series: string;
  synopsis: string;
  title: string;
  wordCount: number;
  sceneText: string;
}

const COLD_RELAY_SYNOPSIS =
  "Forty miles off northern Svalbard, three overwintering technicians on a subsea fiber relay rig intercept an impossible acoustic signal from the seafloor—hours before an unlit vessel drifts out of the pack ice.";

const COLD_RELAY_CH_1 = `At six in the morning the North Atlantic looked like poured concrete.

Nora leaned her forearm against the wet railing of the upper hydrophone deck, letting her breath fog the collar of her fleece. Forty miles off northern Svalbard, winter light never really arrived; it just thinned the dark from black to damp pewter for three hours around noon. Below the steel grating, thirty feet down, slush ice knocked softly against the concrete pilings in a slow, dull rhythm.

She uncapped the thermos wedged under her elbow, took a sip of burnt tea, and checked the frost-caked anemometer spinning above the satellite radome. Twelve knots out of the northeast. Clear enough to see the red blinking strobe on the outer marker buoy half a mile off the stern, and nothing past it except flat water and low cloud.

Inside her left glove, the old scar across her knuckle throbbed the way it always did when the barometer dropped. She screwed the thermos cap back on, lifted the heavy storm latch with her shoulder, and stepped back into the warm diesel smell of the corridor.

* * *

The galley was six paces wide and smelled of fried mackerel and damp wool.

Tomas stood at the two-burner induction plate in his faded olive watch cap, nudging a fillet with a bent steel spatula while the kettle rattled beside it. At the bolted table, Elena Markovic had her laptop propped open beside a scratched aluminum field case, her wire-rimmed glasses sliding halfway down her nose as she scrolled through bathymetry charts.

"You're burning the skin," Elena said without looking up.

"You want crisp skin or boiled fish?" Tomas asked. He slid a plate across the counter as Nora pulled off her outer coat and hung it on the radiator hooks. "How's the deck?"

"Quiet," Nora said, sliding onto the bench opposite Elena. "Outer buoy's drifting ten meters east of pin again. Tide's pulling hard."

"That buoy's been ten meters east since November." Tomas set a chipped mug in front of her and poured the last inch of real coffee from the French press, carefully dividing the dregs between Nora and himself while Elena's mug sat empty.

Elena glanced over the rim of her glasses. "I notice Oslo paid for that tin."

"Oslo paid for three tins," Tomas said, sitting down with his plate. "Two of them were instant, and you drank half the good one on the helicopter out here."

Nora hid a grin behind her mug. Three months into a six-month winter rotation on Barrow Station, arguing over coffee was practically a sport. Outside the small triple-glazed porthole behind Tomas's shoulder, a gull drifted sideways on the wind and vanished into the mist.

Halfway through her fish, Nora noticed the paper chart strip tucked under Elena's elbow. It wasn't a bathymetry print. It was a raw narrowband acoustic sweep from the deep shelf array—the one wired to the trans-Arctic fiber repeater three kilometers down.

Elena caught her eye and slid the strip quietly back inside her folder without a word.

* * *

By eleven, the station hummed in its usual midday rut: the heat exchanger cycling every twelve minutes, the server racks murmuring behind the glass partition of the relay room.

Nora sat with her boots propped on the lower console rail, running routine attenuation checks across the four subsea trunks linking Tromsø to Reykjavik. Lines 1, 2, and 4 held steady—clean glass, predictable thermal drift.

At 11:14, Line 3 dropped flat.

Not a gradual splice failure. Not the jagged tear of a trawler anchor dragging across armored steel. Traffic simply hit zero across all twelve fiber pairs at once, held dead silent for eleven seconds, and snapped straight back to nominal load.

Nora dropped her boots to the deck and leaned in. No seismic alert from Tromsø. No pressure drop in the repeater housing. She pulled up the diagnostic log, half-expecting a firmware fault in the relay rack, then stopped. The optical time-domain trace showed a clean impedance spike at kilometer forty-two—right on the seafloor housing—followed by a two-decibel insertion loss that hadn't been there five minutes ago.

Something had touched the cable.

She reached for the patched headphones hanging beside the monitor, routed the passive seafloor hydrophone onto channel two, and turned the gain up slowly until the hiss of deep current filled her ears.

For twenty seconds there was only the cold, distant wash of water over silt.

Then came a crisp, dull metallic knock.

Three beats of silence. A second knock. Three more beats. A third.

Too even for rockfall. Too sharp and hollow for ice groan. Three thousand meters down, in pitch dark and three hundred atmospheres of pressure, something hard had struck the titanium housing of the repeater—and then the low hum of a shrouded electric thruster faded out into the current.

Nora reached for the intercom switch on the console. "Tomas. Come down to the relay room."

* * *

Seven minutes later, the satellite uplink died.

It didn't stutter through heavy cloud the way it did during storms. The carrier LED on the rack wall simply flipped from green to flat amber, and the continuous telemetry scroll from Tromsø froze mid-line.

Tomas leaned over Nora's shoulder, still holding a wrench from the pump bay. "Antenna icing?"

"Radome heater's pulling full current," Nora said, tapping the manual diagnostic panel. "Dish is clear. We're being jammed on Ka-band."

Behind them, the heavy steel door clicked open. Elena stood in the frame with her parka already zipped to her throat, no laptop in her hands. Her eyes went straight to the amber carrier light, then to the optical trace still frozen on Nora's center screen.

"Line three?" Elena asked softly.

"Eleven seconds of dead glass," Nora said, turning in her chair. "And a thruster signature at three thousand meters."

Before Elena could answer, the overhead work lights flickered once as the station switched off shore-link sync onto local quartz clock. Through the narrow salt-streaked window at the far end of the corridor, the outer red marker buoy blinked twice—and went out.

Tomas walked to the glass and cupped his hands around his eyes. Nora came up beside him.

Half a mile out in the low grey fog, moving slower than the drift ice, the dark silhouette of a sixty-meter hull slid past the broken buoy without a single running light lit. No diesel exhaust. No wake white enough to hear over the slush. Just black steel edging quietly toward the lower service dock.

"Who the hell is that?" Tomas muttered.

Neither of them answered. When Nora glanced back toward the doorway, Elena was already gone.`;

const COLD_RELAY_CH_2 = `By dawn the dark hull was gone, leaving only a thin rainbow slick of hydraulic fluid trapped between the slush cakes along the lower dock.

The galley felt colder than the deck outside. Two ceramic mugs sat untouched beside the sink where they had been left the afternoon before, a skin of grey oil settled across the cold coffee. Nobody had turned on the overhead fluorescents; only the pale blue emergency strip above the hatch threw light across the scuffed linoleum.

Nora sat at the bolted table with her bruised knuckles wrapped around a glass of tap water she wasn't drinking. Her coveralls were soaked to the knees from climbing down to the service catwalk in the sleet. The padlock on the lower equipment hatch hadn't been pried—it had been parted cleanly with a silent thermal cutter, the brass shackle still warm when Tomas picked it up off the grating.

Tomas came through the doorway, shaking sleet off his wool watch cap, and dropped a ring of rusted keys onto the steel table. "Flare locker's empty. Emergency EPIRB beacon's gone from the bridge rack, too."

"And the zodiac?" Nora asked, her voice scraped thin.

"Fuel line sliced clean through." He pulled out a chair and sat down heavily, rubbing a palm across his jaw. "Whoever came up that ladder knew exactly where the breaker box and the beacon lived. Didn't touch a single toolbox."

Nora looked down the short corridor toward the wet lab. The door stood ajar. Inside, the scratched aluminum field case that never left Elena's side was gone from the bench.

* * *

They found Elena in the wet room ten minutes later, standing beside the sampling sink with a dry towel folded over one forearm, waiting for the water to run hot.

She didn't jump when the steel door swung wide. She just turned the tap off and looked from Tomas's sleet-soaked shoulders to Nora's face.

"Your field case is gone," Tomas said flatly.

"I know," Elena said. "I handed it to them on the lower catwalk at two in the morning."

The hum of the heat exchanger filled the narrow room. Nora didn't move from the doorway. She looked down at Elena's heavy rubber deck boots sitting neatly beside the grating—dry, clean, not a speck of salt slush on the treads.

"You didn't go down the catwalk," Nora said quietly. "You lowered it from the winch hatch."

Elena held her gaze for a steady beat, then reached into her slate parka and set a laminated Ministry transit pass—not an oceanography institute card—face-up on the stainless counter between them.

"Line three doesn't just carry bank traffic between Tromsø and Reykjavik," Elena said, her voice completely level. "There's a dark fiber pair spliced into the seabed repeater at kilometer forty-two. Passive acoustic array watching the Barents shelf."

Tomas's jaw tightened. "And you let a ghost ship splice a tap onto my rig?"

"They didn't tap it, Tomas. They swapped the decryption module before Oslo's inspection vessel gets here Thursday." Elena slid the pass an inch across the steel. "Look at the signature Nora pulled off channel two. That wasn't an inspection submersible. Whoever hit the repeater at eleven this morning wasn't ours. They cut the satellite link so we couldn't report the splice, and the ship that docked at two came out of Tromsø under radio silence to pull my logs before the first crew came back for them."

Nora stared at the pass, then back up at Elena's tired eyes. "If they're yours, why did they slice our zodiac fuel line and take the beacon?"

Elena's fingers tightened slightly around the folded towel. For the first time since November, she looked shaken. "Because they didn't tell me they were taking the beacon."

* * *

The cable well smelled of cold rust, brine, and wet rubber.

Nora led the way down the slick iron rungs into the cylindrical ballast shaft built inside the rig's main leg, her headlamp cutting a narrow pale cone through the damp air. Forty feet below the surface, the Atlantic pressed directly against the thick steel hull; every slow swell made the bolts groan softly in the dark.

Tomas followed three rungs above her, a waterproof splicer case slung across his back, breathing steadily through his teeth.

"If they only wanted Elena's logs," Tomas called down, his voice hollow in the steel tube, "there's no reason to trap three civilians out here with no comms."

"Unless the first crew left something attached to the repeater," Nora said, stepping onto the narrow catwalk at the bottom of the well. Water dripped steadily off the overhead conduits onto her hood. "If I bridge the spare copper pair onto the auxiliary maintenance line, I can ping the seafloor housing directly without going through the upstairs racks."

She knelt beside the heavy watertight junction box, cracking the four brass wingnuts loose with her wrench. Inside, the color-coded bundle of subsea leads gleamed cleanly under her headlamp.

Behind her, Tomas shifted his weight toward the thick circular observation port set into the submerged concrete leg—an old inspection window meant for checking marine growth on the intake grates.

"Nora," he said softly.

She glanced back without dropping her wrench. "Yeah?"

"Kill your lamp."

She clicked the switch on her forehead. The shaft dropped into near-black, lit only by the faint green LED inside the open junction box.

Outside the thick curved glass, ten meters out in the dark green water, a pale narrow beam of white light swept slowly across the concrete pilings, paused directly over the intake grate, and slid silently out of sight into the black.

* * *

For a full minute neither of them moved.

The beam did not come back. Only tiny pale flakes of marine snow drifted slowly past the thick glass in the faint wash from the rig's hull above.

Nora let out the breath she had been holding and reached blindly back into the open junction box, her cold fingers closing around the copper patch clips. Before she even touched the terminals, a sharp mechanical click echoed inside the tiny manual chart box bolted beside the hatch.

A pale strip of thermal paper began to feed out into the dark, line by quiet line.

Tomas clicked his pocket flashlight on low, shielding the lens with three fingers, and bent beside her over the narrow tape.

Line 3 hadn't just come back online. The repeater diagnostic had printed a single clean ping echo—not from kilometer forty-two out on the seabed, but from six meters directly underneath their boots, clamped to the outside of the rig's own hull.`;

const CHAPTER_1_TEXT = `Morning fog filled the valley below the logging yard, white and level as a frozen lake, hiding every roof in the village except the smoke rising from the smithy chimney. Up on the ridge the air stayed thin and cold, sharp with fresh pine resin and wet bark.

Cassian wiped his palms down the front of his wool trousers, set his boots in the frost, and swung. The felling axe bit cleanly into green wind-oak, throwing pale chips out across the needles. He kept a steady rhythm until his shoulders began to ache and his breath hung in slow white clouds around his collar. When the fifth trunk finally groaned and went over, he worked down its length stripping the side branches, then drove the blade into the stump and sat on the rough bark to let his arms stop shaking.

From his coat pocket he pulled the creased timber tally and drew five charcoal marks for the autumn tax. For a second he stared at the smudged page, then flipped to the very back where the clerks never bothered to look. Using the blunt edge of the charcoal, he worked on the curve of a hull and three tiers of narrow canvas sails. He had seen an Imperial sky-ship only once, two summers back—a bright silver sliver crossing the mountain gap toward Windmoore—and he still couldn't quite get the rigging lines to sit right on the paper.

A heavy hand came down on his shoulder. "Collector doesn't take drawings, kid."

Jorek stood behind him with a thick coil of hauling rope slung across his chest, squinting through the grey morning light. "Two more cords stacked before noon, or Rane's clerks dock your father's grain share again."

Cassian shut the book with his thumb and slipped it back inside his coat. "I was counting the trunks."

"Sure you were." Jorek started to turn back toward the sledges, then stopped, his gaze catching on the upper ridge trail. Two Rangers in travel-worn grey coats were picking their way down through the pines, long swords tied tight against the damp. The old woodcutter frowned, wet a thumb, and held it out into the open air. "Wind's gone dead."

Only then did Cassian hear how quiet the slope had become. Every morning since he could remember, the mountain draft pulled up from the valley and rattled the dry needles overhead. Now the branches hung motionless above them, and not a single bird called from the brush.

* * *

By evening the wind had found its voice again, carrying woodsmoke and the rich smell of mutton stew through the village square. Iron lanterns hung along the timber hall, swaying gently over the packed dirt while a pack of younger kids chased paper kites in loose circles around the central fire.

"Wash the pitch off before you touch the bread," his mother called without looking up from the cauldron. When Cassian tried to slip past her anyway, she caught him by the chin with one flour-dusted hand and scrubbed a dark smudge off his cheek with the damp corner of her apron.

Across the fire, his ten-year-old sister Tessa had climbed onto an upturned salt barrel and was waving his stolen tally book above her head. "Make way for Captain Cassian!" she announced to three boys who were already doubled over laughing. "Ruler of the clouds!"

Cassian darted around the hearth and caught her by the back of her tunic while she shrieked and curled over the book to keep it out of reach. Beside the cauldron, his father lifted the wooden ladle and watched them with a tired smile. "Leave him his ship, Tess. Another year and the Imperial recruiters will be up this pass looking for tall backs anyway."

Cassian managed to pry the book free, grinning as he tore off a heel of dark bread while Tessa stuck her tongue out at him. With the fire warm against his shins and the whole square loud with clattering bowls and easy talk, the strange stillness up on the ridge felt half a world away.

* * *

Near the western road, the voices thinned out and stopped.

A man stepped out of the twilight into the ring of lantern light, pale road dust dried halfway up his knees and the dull iron badge of the Ranger Corps pinned to his grey coat. Corporal Rygar Stormwake did not glance at the stew pots or the children scrambling off the barrels. He walked straight to Elder Karra beside the stone well.

He kept his voice low, barely audible over the pop and hiss of pine logs, though half the square had fallen quiet enough to catch every word. "How long since the ridge wards were fed?"

Karra tucked her hands into her sleeves and looked down at the dirt between her boots. "Overseer Rane promised the jade wagon before harvest. Then he wrote saying before first frost."

Rygar's jaw tightened. "Three months dry?"

"We sent two riders down the pass to Windmoore, Corporal. His clerks told them the border forts have priority this season."

Beside the fire, Tessa lowered the wooden bowl against her chest. Her voice sounded small in the sudden hush. "Elder Karra? Are the wards broken?"

Rygar turned his head toward her. The hardness stayed in his eyes for a fraction of a second before he smoothed his face out and met her look evenly. "No, kid. Go finish your supper."

Nobody went back to talking. High on the dark granite ridge above the rooftops, one of the carved ward-stones flickered a thin, sickly green—twice—and went dark.

* * *

Cassian woke in the middle of the night to complete silence.

He lay under his quilt staring up at the dark rafters, waiting for the familiar sounds of the house. The shutters weren't tapping against the frame. The roof timbers weren't creaking under the ridge draft. Fifteen years on this mountain, and he had never heard the wind stop so completely it pressed against his ears.

Then the floorboards jumped beneath his cot. A deep, dull thump rolled through the walls, followed a heartbeat later by another.

He kicked free of the bedding and reached the window just as the nearest ward-pillar up the slope burst open in a shower of pale green sparks. Above the roofs, something tore through the night air with the sound of heavy sailcloth ripping in half. Down in the middle of the square, the dark split open in a jagged red seam.

Shapes poured out of it at a dead sprint—lean, oversized hounds moving almost soundlessly on broad paws, pale froth flying from jaws far too wide for any wolf. A lantern cart tipped in a sudden wash of burning oil. Dry thatch caught along the neighbor's eaves with a hollow roar, and before Cassian could draw another breath, the front wall of his own house buckled inward.

Hot smoke rolled across the floor. Through the orange glare he saw his mother pinned across the legs by a split oak beam, one arm thrown protectively over Tessa as sparks drifted down from the loft.

"Cass!" Tessa's cry broke off into a ragged cough.

He dropped onto his knees beside the beam, wedging his fingers beneath the splintered wood until his palms tore open. Bracing his boots against the hearthstone, he heaved with everything left in his back. The timber shifted an inch—just enough for Tessa to wrench her shoulder free—when the ridgepole overhead gave a sharp, sickening crack.

His mother found his eyes through the haze. She shoved Tessa hard toward the broken doorway and threw one hand out toward Cassian just as the roof came down in a wall of fire and falling slate.

The rush of heat threw him backward into the mud outside. Blinded by smoke, coughing until his chest burned, he saw his father step into the open gap of the doorway gripping his two-handed felling axe. His father met the first hound cleanly across the shoulder, knocking it sideways through the garden fence. Two more burst out of the smoke on his blind side and dragged him down before he could wrench the steel loose.

Cassian scrambled to get his feet under him, and his legs refused to hold his weight.

A hand seized the back of his coat and hauled him upright. "Run!" Rygar shouted over the crackle of burning timber. The Ranger stepped cleanly into the gap between them and swept his long sword in a low arc. A razor-thin crescent of compressed wind tore off the blade, slicing the nearest hound across the ribs and hurling the second one end over end into the ditch.

"East into the oaks! Don't look back!"

Cassian stumbled backward two paces, spun around, and ran blindly into the dark trees while the heat of the square rolled against his back.

* * *

Half a mile up the slope, beneath the low branches of an old wind-oak, Cassian went down on his hands and knees and threw up into the pine needles until his ribs felt bruised. Ash clung to the back of his throat. When he finally lifted his hands in the faint glow filtering through the trunks, his palms were black with soot and wet with blood from the splinters.

Far below through the black pines, the village burned in a low orange smear against the mountain.

A dry branch snapped twenty paces down the slope. Cassian scrambled backward until his spine hit the rough bark, fingers clawing blindly at the roots.

"Easy," a hoarse voice rasped out of the dark.

Rygar staggered between the trunks, his left arm pressed tight against his side. Dark blood soaked his grey coat from armpit to hip, and every breath came out thin and wet. He lowered himself onto one knee beside Cassian and let his head drop forward.

"Tessa," Cassian managed, his voice barely more than air. "My father—did anyone else make it out?"

Rygar stared down at the needles for a long, heavy moment. "They came straight up the center of the square. Too many at once. I held the south lane as long as I could, Cassian. I think we're all that reached the trees."

The words seemed to arrive from somewhere far off, refusing to settle. Instead Cassian found himself staring at the dark shine welling between Rygar's gloved fingers. Without speaking, he unclasped his wool cloak, worried a tear into the hem with his teeth, and ripped a long strip free. He folded the rest into a thick pad, knelt beside the Ranger, and pressed it firmly against the torn leather along his ribs.

Rygar hissed sharply through his teeth, watching the boy's face, and didn't push him away.

Cassian wound the cloth strip around the man's chest and pulled the knot tight. As long as he kept his eyes fixed on his own hands, they stayed steady.

"Cassian," Rygar began quietly.

"Don't," Cassian said, his voice flat. "Just stay still."

Rygar eased his shoulders back against the trunk and shut his eyes. High overhead in the dark canopy, the mountain wind finally stirred again, cold and steady through the needles.

"Windmoore is three days south along the ridge," Rygar said after a minute, opening his eyes. "We move before sunrise."

Cassian sat back on his heels, watching the dull orange glow shift between the distant pines, and gave one stiff nod.`;

export const REFERENCE_STORY_CHAPTERS: ReferenceStoryChapter[] = [
  {
    slug: "cold-relay-ch-1",
    series: "Cold Relay",
    synopsis: COLD_RELAY_SYNOPSIS,
    title: "Cold Relay: Chapter 1: Dead Cable",
    wordCount: countWords(COLD_RELAY_CH_1),
    sceneText: COLD_RELAY_CH_1,
  },
  {
    slug: "cold-relay-ch-2",
    series: "Cold Relay",
    synopsis: COLD_RELAY_SYNOPSIS,
    title: "Cold Relay: Chapter 2: Below the Ice",
    wordCount: countWords(COLD_RELAY_CH_2),
    sceneText: COLD_RELAY_CH_2,
  },
  {
    slug: "zenith-ch-1",
    series: "Zenith Empire",
    synopsis:
      "In the windswept frontier mountains of the Zenith Empire, fifteen-year-old Cassian loses his mountain village to a corrupted ward failure and begins his road toward Windmoore.",
    title: "Zenith Empire: Chapter 1: Another Dawn",
    wordCount: countWords(CHAPTER_1_TEXT),
    sceneText: CHAPTER_1_TEXT,
  },
];
