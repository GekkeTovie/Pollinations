/**
 * The bench fact pack for a five-pin brass pin-tumbler padlock.
 *
 * Every word in this file is checked against the sources listed at the bottom.
 * The AI guide (Nell) may only use the card of the part in front of her; she
 * never invents parts, sizes or history. Keep this file identical to
 * community/lock-bench-fact-pack.md (a unit test checks the part list).
 */

export type StageId = 'whole' | 'open' | 'stack' | 'turn';
export type PartId =
  | 'shackle'
  | 'body'
  | 'keyway'
  | 'key'
  | 'plug'
  | 'shear-line'
  | 'key-pins'
  | 'driver-pins'
  | 'springs'
  | 'locking-bolts'
  | 'cam'
  | 'shackle-spring';
export type SourceId = 'engineeringmindset' | 'proofscene' | 'capitol' | 'lemelson';

export interface Source {
  id: SourceId;
  title: string;
  url: string;
}

export const SOURCES: Source[] = [
  {
    id: 'engineeringmindset',
    title: 'The Engineering Mindset — How Padlocks Work',
    url: 'https://theengineeringmindset.com/how-padlocks-work/',
  },
  {
    id: 'proofscene',
    title: 'ProofScene — How Does a Lock Work? Inside a Padlock',
    url: 'https://proofscene.com/inside/padlock',
  },
  {
    id: 'capitol',
    title: 'Capitol Door & Window — How a Pin Tumbler Lock Works',
    url: 'https://www.capitoldoor.com/manual-keying-how-a-pin-tumbler-lock-works.html',
  },
  {
    id: 'lemelson',
    title: 'Lemelson-MIT — Linus Yale',
    url: 'https://lemelson.mit.edu/resources/linus-yale',
  },
];

export interface Part {
  id: PartId;
  no: number;
  name: string;
  aka?: string;
  /** One-line role, used on chips. */
  short: string;
  /** Stages in which this part is on the bench drawing and can be tapped (the keyway is only visible while the key is out). */
  stages: StageId[];
  /** What it does. */
  what: string;
  /** What would happen without it. */
  without: string;
  /** One true detail worth remembering. */
  detail: string;
  source: SourceId;
}

export interface Stage {
  id: StageId;
  index: number;
  tab: string;
  title: string;
  lead: string;
  /** Label of the button that moves to the next stage, or null on the last stage. */
  nextLabel: string | null;
  /** Part that gets picked when you enter the stage without a part in view. */
  focusPart: PartId;
  caption: string;
}

export const STAGES: Stage[] = [
  {
    id: 'whole',
    index: 0,
    tab: 'Whole lock',
    title: 'On the bench',
    lead: 'A five-pin brass padlock, shut tight. Tap any part you can see to find out what it does.',
    nextLabel: 'Take the body off',
    focusPart: 'shackle',
    caption: 'Whole lock. Four parts show from the outside; open the body to meet the rest.',
  },
  {
    id: 'open',
    index: 1,
    tab: 'Open the body',
    title: 'The cutaway',
    lead: 'The body is opened in cross-section with the key in place. Five pin stacks cross the line between plug and body.',
    nextLabel: 'Zoom in on one pin stack',
    focusPart: 'plug',
    caption: 'Cutaway view (schematic, not to scale). The key is shown in place; the linkage from cam to bolts is simplified.',
  },
  {
    id: 'stack',
    tab: 'One pin stack',
    index: 2,
    title: 'One chamber, up close',
    lead: 'A spring, a driver pin and a key pin share one chamber. The key cut decides where the split between them lands.',
    nextLabel: 'Put the key in and turn it',
    focusPart: 'key-pins',
    caption: 'One pin chamber, magnified. The dashed line is the shear line: the joint where the plug meets the body.',
  },
  {
    id: 'turn',
    index: 3,
    tab: 'Turn the key',
    title: 'Line up all five, then turn',
    lead: 'With the right key every gap sits at the shear line. Turn the plug and watch what the cam does to the shackle.',
    nextLabel: null,
    focusPart: 'shear-line',
    caption: 'Cutaway view (schematic, not to scale). The cam and locking bolts are drawn beside the plug so you can see them move.',
  },
];

export const PARTS: Part[] = [
  {
    id: 'shackle',
    no: 1,
    name: 'The shackle',
    short: 'The hardened steel U-loop that hangs the lock.',
    stages: ['whole', 'open', 'turn'],
    what: 'The U-shaped steel loop that hooks through a hasp or chain. Both legs go into the lock body, and a notch on each leg catches a locking bolt so the shackle cannot be pulled out.',
    without: 'There would be nothing to hang the lock with. The body would be a loose lump of brass.',
    detail: 'On better padlocks the shackle is hardened steel, so a saw or bolt cutter has a much harder time cutting through it.',
    source: 'engineeringmindset',
  },
  {
    id: 'body',
    no: 2,
    name: 'The body',
    aka: 'the shell or housing',
    short: 'The brass case that holds every other part.',
    stages: ['whole', 'open', 'turn'],
    what: 'The fixed brass case. It holds the plug, the pin chambers, the springs and the locking bolts, and it has holes at the top for the two shackle legs.',
    without: 'Every pin and spring would spill out, and the plug would have nothing to turn inside.',
    detail: 'Brass is chosen because it machines cleanly and resists rust. Many padlock bodies are solid brass or brass-plated steel.',
    source: 'capitol',
  },
  {
    id: 'keyway',
    no: 3,
    name: 'The keyway',
    short: 'The shaped slot that lets in keys with a matching profile.',
    stages: ['whole'],
    what: 'The slot in the face of the plug where the key goes in. Its profile matches the grooves and ridges on the key, so only a key with a matching profile can slide in. A key with the wrong cuts can still enter, but it will not turn the plug.',
    without: 'Any flat piece of metal could push the pins around, and the lock would lose its first line of defence.',
    detail: 'Locksmiths call the cross-section of the slot the keyway. It is cut to a profile, such as the common paracentric keyway.',
    source: 'capitol',
  },
  {
    id: 'key',
    no: 4,
    name: 'The key',
    short: 'A flat blade with five cuts that lift the pins.',
    stages: ['whole', 'open', 'stack', 'turn'],
    what: 'A flat steel blade with five precision cuts along one edge. Each cut is a different depth and belongs to one pin stack: as the key slides in, its cuts lift the key pins to the exact height the lock needs.',
    without: 'The springs would hold every pin stack down across the shear line, and the plug could never turn.',
    detail: 'The pattern of cuts is called the bitting. Change the depths of the five cuts and you have the key for a different lock of the same type.',
    source: 'proofscene',
  },
  {
    id: 'plug',
    no: 5,
    name: 'The plug',
    aka: 'the cylinder plug',
    short: 'The barrel that turns with the key.',
    stages: ['open', 'turn'],
    what: 'The round barrel inside the body. It carries the keyway and the lower half of every pin chamber, and it turns only when nothing blocks it at the shear line.',
    without: 'There would be no turning part to move the cam. The key would have nothing to grip and turn.',
    detail: 'The plug is machined to a very tight fit inside the body. The narrow joint between the two is the shear line.',
    source: 'capitol',
  },
  {
    id: 'shear-line',
    no: 6,
    name: 'The shear line',
    short: 'The joint where the plug meets the body.',
    stages: ['open', 'stack', 'turn'],
    what: 'The thin circular boundary between the turning plug and the fixed body. The plug can rotate only when every pin stack is split exactly at this line: key pins below, driver pins above.',
    without: 'If even one pin still crosses the shear line, it acts like a bolt between plug and body and the plug stays put.',
    detail: 'All five pin stacks must be set to the same line at the same moment. The right key does all five at once.',
    source: 'proofscene',
  },
  {
    id: 'key-pins',
    no: 7,
    name: 'Key pins',
    aka: 'bottom pins',
    short: 'Five pins of different lengths that rest on the key cuts.',
    stages: ['open', 'stack', 'turn'],
    what: 'Five short brass pins, one at the bottom of each pin stack. Their lengths differ, and each one rests on its own cut in the key.',
    without: 'There would be nothing for the key cuts to lift, so the key could not set the driver pins at the shear line.',
    detail: 'Key pins have rounded tips so the key slides under them smoothly. Their different lengths are what make each key code different.',
    source: 'proofscene',
  },
  {
    id: 'driver-pins',
    no: 8,
    name: 'Driver pins',
    aka: 'top pins',
    short: 'The pins above the key pins that block the plug.',
    stages: ['open', 'stack', 'turn'],
    what: 'One driver pin sits above each key pin, pushed down by a spring. With no key in, or with the wrong key, a driver pin straddles the shear line and pins the plug to the body.',
    without: 'The key pins alone would not lock the plug to the body, and the lock would open with almost any key.',
    detail: 'In most locks all five driver pins are the same length. The key pins do the coding.',
    source: 'capitol',
  },
  {
    id: 'springs',
    no: 9,
    name: 'Pin springs',
    short: 'Small coils that push every pin stack down toward the keyway.',
    stages: ['open', 'stack', 'turn'],
    what: 'One tiny coil spring sits at the top of each pin chamber and pushes the driver pin and key pin down. That keeps the pins touching the key and resets the lock when the key is pulled out.',
    without: 'The pins would rattle loose and could stay lined up after the key was removed, leaving the lock open.',
    detail: 'The springs sit in the body above the shear line, so they never block the plug from turning.',
    source: 'capitol',
  },
  {
    id: 'locking-bolts',
    no: 10,
    name: 'Locking bolts',
    short: 'Steel bars that drop into the shackle notches.',
    stages: ['open', 'turn'],
    what: 'Sliding steel bars that sit in the notches on the shackle legs. While they are in place the shackle cannot move. The cam pulls them back when the plug turns.',
    without: 'The shackle would slide straight out of the body with a tug, and the lock would not lock at all.',
    detail: 'Many padlocks use two bolts so both legs of the shackle are held. Sellers call that double locking.',
    source: 'proofscene',
  },
  {
    id: 'cam',
    no: 11,
    name: 'The cam',
    aka: 'the tailpiece',
    short: 'The arm behind the plug that turns to move the bolts.',
    stages: ['open', 'turn'],
    what: 'A small arm fixed to the far end of the plug. When the plug turns with the key, the cam turns with it and slides the locking bolts back out of the shackle notches.',
    without: 'The plug would spin without releasing the shackle. The key would turn, but the lock would stay shut.',
    detail: 'Locksmiths also call this part the tailpiece. Its shape is matched to the locking mechanism it drives.',
    source: 'proofscene',
  },
  {
    id: 'shackle-spring',
    no: 12,
    name: 'The shackle spring',
    short: 'The spring that pops the shackle up when it unlocks.',
    stages: ['open', 'turn'],
    what: 'A small spring inside the body that pushes the shackle upward. Once the locking bolts slide out of the notches, the spring lifts the shackle so the lock springs open.',
    without: 'The lock would still unlock, but the shackle would stay put and you would have to pull it up yourself.',
    detail: 'It works only after the bolts let go. The bolts, not the spring, hold the shackle shut.',
    source: 'proofscene',
  },
];

export const PART_BY_ID: Record<PartId, Part> = Object.fromEntries(PARTS.map((part) => [part.id, part])) as Record<
  PartId,
  Part
>;

export function getPart(id: PartId): Part {
  return PART_BY_ID[id];
}

export function getSource(id: SourceId): Source {
  const source = SOURCES.find((item) => item.id === id);
  if (!source) throw new Error(`Unknown source: ${id}`);
  return source;
}

export function getStage(id: StageId): Stage {
  const stage = STAGES.find((item) => item.id === id);
  if (!stage) throw new Error(`Unknown stage: ${id}`);
  return stage;
}

export function partsInStage(stageId: StageId): Part[] {
  return PARTS.filter((part) => part.stages.includes(stageId));
}

export function isPartInStage(partId: PartId, stageId: StageId): boolean {
  return PART_BY_ID[partId].stages.includes(stageId);
}

/** The short true history of the pin-tumbler lock shown in the bench notes. */
export const HISTORY_NOTE =
  'Pin-tumbler locks go back to ancient Egypt, where a large wooden lock used pins that dropped into slots. In 1861 Linus Yale Jr. patented a small cylinder lock with a flat, serrated key; his father, Linus Yale Sr., had built pin-tumbler locks before him. Most padlocks like this one still follow that flat-key pattern.';
