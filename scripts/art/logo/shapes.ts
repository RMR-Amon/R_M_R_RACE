/**
 * Where the parts of the logo lie in its picture (source.png, 1672 × 941): the plates the letters are put
 * together from, the squares of the flags, the marks of the makers and the areas that belong to the arcs
 * and to the lines of light. All numbers are pixels of the picture. The tool that cuts the logo into
 * layers (main.ts) and the film of the intro, where everything flies together, both work from them.
 */
export const PIC = { w: 1672, h: 941 };

/** the part of the picture the logo on the pages shows */
export const VIEW = { x: 16, y: 112, w: 1640, h: 712 };

export type Pt = readonly [number, number];
export type LetterId = 'r1' | 'm' | 'r2';

export interface Plate {
  id: string;
  letter: LetterId;
  points: Pt[];
}

/** the plates: cut along the edges of the letters and, where a letter has to come apart, through it */
export const PLATES: Plate[] = [
  { id: 'r1-top', letter: 'r1', points: [[255, 294], [313, 290], [360, 287], [571, 286], [585, 290], [595, 299], [643, 359], [572, 458], [563, 466], [552, 469.5], [457, 469.5], [495.5, 399], [525, 361], [515, 356.5], [203, 361]] },
  { id: 'r1-stem', letter: 'r1', points: [[259, 398], [495.5, 399], [457, 469.5], [345, 479], [285, 564], [82, 633]] },
  { id: 'r1-leg', letter: 'r1', points: [[345, 479], [457, 469.5], [633, 603], [474, 602]] },
  { id: 'm-foot', letter: 'm', points: [[658, 377], [712, 439], [639, 576], [566, 516]] },
  { id: 'm-left', letter: 'm', points: [[612, 294], [750, 294], [852, 421], [814, 547]] },
  { id: 'm-right', letter: 'm', points: [[852, 421], [988, 294], [1111, 294], [1043, 431], [938, 443], [814, 547]] },
  { id: 'm-leg', letter: 'm', points: [[938, 443], [1043, 431], [953, 608], [860, 603]] },
  { id: 'r2-top', letter: 'r2', points: [[1131, 296], [1300, 294], [1330, 291], [1441, 291], [1448, 297], [1527, 381], [1490, 416], [1467, 440], [1440, 458], [1415, 471], [1371, 486], [1360, 399], [1389, 364], [1381, 361], [1095, 361]] },
  { id: 'r2-stem', letter: 'r2', points: [[1076, 398], [1215, 398], [1188, 513], [1165, 512], [1145, 476], [1104, 557], [973, 608]] },
  { id: 'r2-leg', letter: 'r2', points: [[1215, 398], [1360, 399], [1371, 486], [1548, 603], [1291, 602], [1188, 513]] },
];

/** the outlines of whole letters (the light that runs over them is cut by these) */
export const OUTLINES: Record<LetterId, Pt[][]> = {
  r1: [[[255, 294], [313, 290], [360, 287], [571, 286], [585, 290], [595, 299], [643, 359], [572, 458], [563, 466], [552, 469.5], [457, 469.5], [633, 603], [474, 602], [345, 479], [285, 564], [82, 633], [259, 398], [495.5, 399], [525, 361], [515, 356.5], [203, 361]]],
  m: [
    [[658, 377], [712, 439], [639, 576], [566, 516]],
    [[612, 294], [750, 294], [852, 421], [988, 294], [1111, 294], [953, 608], [860, 603], [938, 443], [814, 547]],
  ],
  r2: [[[1131, 296], [1300, 294], [1330, 291], [1441, 291], [1448, 297], [1527, 381], [1490, 416], [1467, 440], [1440, 458], [1415, 471], [1371, 486], [1548, 603], [1291, 602], [1188, 513], [1165, 512], [1145, 476], [1104, 557], [973, 608], [1076, 398], [1360, 399], [1389, 364], [1381, 361], [1095, 361]]],
};

/** the squares of the two flags */
export const TILES: { id: string; flag: 'a' | 'b'; points: Pt[] }[] = [
  { id: 'a1', flag: 'a', points: [[621, 172], [669, 172], [638, 208], [590, 208]] },
  { id: 'a2', flag: 'a', points: [[716, 171], [766, 171], [737, 207.5], [689, 207.5]] },
  { id: 'a3', flag: 'a', points: [[527, 207.5], [580, 207.5], [548, 244], [491, 245]] },
  { id: 'a4', flag: 'a', points: [[639, 207.5], [688, 207.5], [659, 244], [607, 244]] },
  { id: 'a5', flag: 'a', points: [[741, 207.5], [789, 207.5], [760, 242], [712, 242]] },
  { id: 'a6', flag: 'a', points: [[551, 243], [603, 243], [573, 277], [521, 277]] },
  { id: 'a7', flag: 'a', points: [[661, 242.5], [712, 242], [688, 271], [638, 272]] },
  { id: 'b1', flag: 'b', points: [[1090, 608.5], [1167, 608.5], [1129, 659], [1051, 659]] },
  { id: 'b2', flag: 'b', points: [[1235, 608.5], [1274, 608.5], [1282, 614], [1300, 614.5], [1269, 657], [1200, 657]] },
  { id: 'b3', flag: 'b', points: [[1129, 656], [1200, 656], [1164, 705], [1090, 706]] },
  { id: 'b4', flag: 'b', points: [[1270, 655.5], [1338, 654.5], [1301, 703], [1235, 704.5]] },
];

/** the marks outside of the letters */
export const MARKS: { id: 'f1' | 'audi' | 'mitsubishi'; box: [number, number, number, number] }[] = [
  { id: 'f1', box: [806, 306, 118, 38] },
  { id: 'audi', box: [288, 624, 170, 68] },
  { id: 'mitsubishi', box: [1348, 616, 200, 70] },
];

/** the marks inside of the letters: the film brings them by themselves, so the plates are needed without them */
export const INNER: { id: string; plate: string; points: Pt[] }[] = [
  { id: 'crest', plate: 'r1-top', points: [[407, 302], [451, 302], [451, 332], [443, 344], [429, 353], [415, 344], [407, 332]] },
  { id: 'porsche', plate: 'r1-stem', points: [[150, 534], [274, 534], [274, 554], [262, 578], [142, 578], [142, 558]] },
  { id: 'amg', plate: 'r2-top', points: [[1146, 338], [1166, 314], [1298, 314], [1298, 339]] },
];

/** the word in the second line is right: its letters also stand in the first one, which the picture misspells */
export const SPELLING = { from: [146, 558, 114, 18] as const, to: [161.5, 535.3] as const, clear: [160, 536, 112, 16] as const };

/** the arcs: where each one lies, and the line their light runs along (from its tail to its end) */
export const ARCS: { id: 'top' | 'bottom'; area: Pt[]; spine: Pt[] }[] = [
  {
    id: 'top',
    area: [[790, 300], [860, 250], [980, 198], [1130, 146], [1260, 131], [1380, 131], [1430, 134], [1500, 136], [1590, 163], [1622, 200], [1620, 240], [1612, 285], [1590, 318], [1540, 377], [1532, 384], [1527, 372], [1474, 312], [1452, 286], [1440, 277], [1120, 279], [1000, 290], [985, 285], [900, 292], [852, 302]],
    spine: [[838, 276], [960, 222], [1100, 184], [1240, 161], [1340, 153], [1430, 152], [1500, 164], [1550, 193], [1568, 232], [1560, 275], [1535, 312], [1505, 340]],
  },
  {
    id: 'bottom',
    area: [[8, 694], [45, 662], [100, 646], [293, 577], [310, 566], [398, 541], [410, 558], [474, 629], [668, 630], [680, 616], [850, 606], [862, 613], [934, 613], [928, 626], [957, 636], [960, 650], [800, 701], [700, 729], [620, 737], [560, 752], [480, 772], [400, 792], [200, 813], [95, 802], [70, 740]],
    spine: [[915, 622], [800, 655], [680, 690], [560, 722], [440, 748], [320, 766], [220, 770], [150, 756], [122, 722], [140, 682], [190, 640], [260, 600], [380, 553]],
  },
];

/** the lines of light and the tails of the flags, by the side they come from */
export const STREAKS: { id: string; area: Pt[]; from: -1 | 1 }[] = [
  { id: 'left-high', area: [[60, 186], [600, 186], [600, 205], [512, 207], [470, 258], [440, 274], [60, 274]], from: -1 },
  { id: 'left-mid', area: [[0, 298], [226, 298], [188, 348], [0, 348]], from: -1 },
  { id: 'left-low', area: [[0, 790], [95, 803], [200, 814], [400, 794], [620, 790], [620, 858], [0, 858]], from: -1 },
  { id: 'right-high', area: [[1380, 114], [1672, 114], [1672, 168], [1600, 168], [1590, 150], [1500, 133.5], [1380, 131]], from: 1 },
  { id: 'right-mid', area: [[1457, 520], [1672, 520], [1672, 568], [1522, 568]], from: 1 },
  { id: 'middle-low', area: [[560, 754], [620, 739], [700, 731], [800, 703], [960, 701], [1080, 701], [1080, 770], [560, 790]], from: 1 },
  { id: 'right-low', area: [[1160, 688], [1600, 688], [1600, 706], [1160, 706]], from: 1 },
  { id: 'flag-low', area: [[880, 650], [1052, 655], [1040, 690], [880, 690]], from: -1 },
  { id: 'flag-high', area: [[768, 200], [975, 200], [975, 216], [763, 216]], from: 1 },
];
