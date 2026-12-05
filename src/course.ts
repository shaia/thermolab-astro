/**
 * The course map: every module of ThermoLab, in both languages, and the objectives of every
 * written lesson.
 *
 * ThermoLab is organised in nineteen modules (00–18), grouped into four parts. The platform this
 * course is forked from numbers everything chapter.lesson, so a module is a chapter here and its
 * first lesson is <module>.1: module 04, "the microscopic origin of pressure", is lesson 4.1. A
 * module may later split into several lessons (4.1, 4.2, …) without renumbering anything.
 *
 * Objective texts are plain text (lesson header, progress), no TeX. A formula inside Hebrew is
 * wrapped in U+2066 … U+2069 so the bidi algorithm keeps it in reading order.
 */

import type { Lang } from './i18n';

export type Text = Record<Lang, string>;

export interface Objective {
  id: string;
  text: Text;
}

export interface PlannedLesson {
  id: string;
  title: Text;
  objectives: Objective[];
}

export type Part = 'foundations' | 'thermodynamics' | 'statistical' | 'advanced';

export interface Chapter {
  /** the module number */
  n: number;
  part: Part;
  title: Text;
  lessons: PlannedLesson[];
}

export const PARTS: Record<Part, Text> = {
  foundations: { en: 'Foundations', he: 'יסודות' },
  thermodynamics: { en: 'Thermodynamics', he: 'תרמודינמיקה' },
  statistical: { en: 'Statistical mechanics', he: 'מכניקה סטטיסטית' },
  advanced: { en: 'Advanced topics', he: 'נושאים מתקדמים' },
};

const LRI = '⁦';
const PDI = '⁩';
const f = (formula: string) => `${LRI}${formula}${PDI}`;

/** A module not yet moved to this platform: one planned lesson, titled like the module. */
const planned = (n: number, part: Part, en: string, he: string): Chapter => ({
  n,
  part,
  title: { en, he },
  lessons: [{ id: `${n}.1`, title: { en, he }, objectives: [] }],
});

export const chapters: Chapter[] = [
  {
    n: 0,
    part: 'foundations',
    title: { en: 'Orientation: how many makes a law', he: 'התמצאות: כמה זה מספיק כדי שיתקיים חוק' },
    lessons: [
      {
        id: '0.1',
        title: { en: 'How many makes a law', he: 'כמה זה מספיק כדי שיתקיים חוק' },
        objectives: [
          {
            id: 'OBJ-0.1-1',
            text: {
              en: 'Explain how predictable aggregate behaviour emerges from unpredictable individual events, using the average of many independent random quantities.',
              he: 'להסביר כיצד התנהגות מצרפית צפויה נובעת מאירועים בודדים בלתי צפויים, באמצעות הממוצע של גדלים מקריים בלתי תלויים רבים.',
            },
          },
          {
            id: 'OBJ-0.1-2',
            text: {
              en: 'Compute the mean and variance of a discrete random variable, and of the sum and average of N independent copies of it.',
              he: `לחשב את התוחלת והשונות של משתנה מקרי בדיד, ושל הסכום והממוצע של ${f('N')} עותקים בלתי תלויים שלו.`,
            },
          },
          {
            id: 'OBJ-0.1-3',
            text: {
              en: 'Derive and apply the N^(-1/2) law: the relative scatter of an average falls as N^(-1/2) while the absolute scatter of a sum grows as N^(1/2).',
              he: `לגזור וליישם את חוק ${f('N^(−1/2)')}: הפיזור היחסי של ממוצע דועך כמו ${f('N^(−1/2)')}, בעוד הפיזור המוחלט של סכום גדל כמו ${f('N^(1/2)')}.`,
            },
          },
          {
            id: 'OBJ-0.1-4',
            text: {
              en: 'Check a formula by dimensional analysis in SI units, and state the unit conventions this course uses.',
              he: `לבדוק נוסחה בעזרת ניתוח ממדי ביחידות ${f('SI')}, ולנסח את מוסכמות היחידות שהקורס הזה משתמש בהן.`,
            },
          },
          {
            id: 'OBJ-0.1-5',
            text: {
              en: 'Compute partial derivatives in held-variable notation, form a total differential, and evaluate the line integral of a differential form along a path.',
              he: 'לחשב נגזרות חלקיות בסימון של משתנה מוחזק, להרכיב דיפרנציאל שלם, ולחשב אינטגרל קווי של תבנית דיפרנציאלית לאורך מסלול.',
            },
          },
          {
            id: 'OBJ-0.1-6',
            text: {
              en: 'Decide whether a differential form is exact using the mixed-partials criterion, and exhibit an inexact form whose integral depends on the path.',
              he: 'להכריע אם תבנית דיפרנציאלית מדויקת בעזרת קריטריון הנגזרות המעורבות, ולהציג תבנית לא מדויקת שהאינטגרל שלה תלוי במסלול.',
            },
          },
          {
            id: 'OBJ-0.1-7',
            text: {
              en: 'State the conventions this course runs on: the sign of work in the first law, the meaning of the inexact differential, and what the epistemic labels and model specifications promise.',
              he: 'לנסח את המוסכמות שהקורס פועל לפיהן: הסימן של העבודה בחוק הראשון, משמעות הדיפרנציאל הלא מדויק, ומה מבטיחות התוויות האפיסטמיות ומפרטי המודל.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 1,
    part: 'thermodynamics',
    title: { en: 'Thermal equilibrium', he: 'שיווי משקל תרמי' },
    lessons: [
      {
        id: '1.1',
        title: { en: 'What makes two temperatures the same', he: 'מה הופך שתי טמפרטורות לאותה טמפרטורה' },
        objectives: [
          {
            id: 'OBJ-1.1-1',
            text: {
              en: 'State the zeroth law of thermodynamics and explain why it is what makes temperature a well-defined, transitive property.',
              he: 'לנסח את החוק האפס של התרמודינמיקה ולהסביר מדוע הוא זה שהופך את הטמפרטורה לתכונה מוגדרת היטב וטרנזיטיבית.',
            },
          },
          {
            id: 'OBJ-1.1-2',
            text: {
              en: 'Explain thermal equilibrium as the state at which net heat flow between two bodies in contact stops, and identify what continues at the microscopic level.',
              he: 'להסביר את שיווי המשקל התרמי כמצב שבו נפסקת זרימת החום נטו בין שני גופים במגע, ולזהות מה נמשך ברמה המיקרוסקופית.',
            },
          },
          {
            id: 'OBJ-1.1-3',
            text: {
              en: 'Derive the equilibrium temperature T_eq = (C_A T_A + C_B T_B)/(C_A + C_B) from conservation of energy, and predict how it depends on the two heat capacities.',
              he: `לגזור משימור האנרגיה את טמפרטורת שיווי המשקל ${f('T_eq = (C_A T_A + C_B T_B)/(C_A + C_B)')}, ולחזות כיצד היא תלויה בשני קיבולי החום.`,
            },
          },
          {
            id: 'OBJ-1.1-4',
            text: {
              en: 'Derive and interpret the exponential relaxation law T_A(t) − T_B(t) = (T_A(0) − T_B(0)) e^(−t/τ), and state what determines the relaxation time τ.',
              he: `לגזור ולפרש את חוק הרלקסציה המעריכי ${f('T_A(t) − T_B(t) = (T_A(0) − T_B(0)) e^(−t/τ)')}, ולנסח מה קובע את זמן הרלקסציה ${f('τ')}.`,
            },
          },
          {
            id: 'OBJ-1.1-5',
            text: {
              en: 'Verify computationally that a discrete stochastic energy-exchange model converges to the analytic relaxation law as the system size grows, and state what the simulation does and does not establish.',
              he: 'לאמת חישובית שמודל בדיד והסתברותי של החלפת אנרגיה מתכנס אל חוק הרלקסציה האנליטי ככל שהמערכת גדלה, ולנסח מה הסימולציה מבססת ומה אינה מבססת.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 2,
    part: 'thermodynamics',
    title: { en: 'Equations of state', he: 'משוואות מצב' },
    lessons: [
      {
        id: '2.1',
        title: { en: 'A lighter that sloshes: equations of state', he: 'מצית שמשכשך: משוואות מצב' },
        objectives: [
          {
            id: 'OBJ-2.1-1',
            text: {
              en: 'State the state postulate for a simple compressible substance (fixing two independent intensive variables fixes every other equilibrium property), and explain why all equilibrium states therefore form a single surface in (P, v, T) space.',
              he: `לנסח את הנחת המצב עבור חומר דחיס פשוט (קיבוע שני משתנים אינטנסיביים בלתי תלויים מקבע כל תכונת שיווי משקל אחרת), ולהסביר מדוע, כתוצאה מכך, כל מצבי שיווי המשקל מרכיבים משטח יחיד במרחב ${f('(P, v, T)')}.`,
            },
          },
          {
            id: 'OBJ-2.1-2',
            text: {
              en: 'Classify a thermodynamic variable as intensive or extensive by the doubling test, form per-particle densities such as v = V/N, and predict which quantities change when two identical systems are joined.',
              he: `לסווג משתנה תרמודינמי כאינטנסיבי או אקסטנסיבי באמצעות מבחן ההכפלה, ליצור צפיפויות לחלקיק כגון ${f('v = V/N')}, ולחזות אילו גדלים משתנים כאשר מחברים שתי מערכות זהות.`,
            },
          },
          {
            id: 'OBJ-2.1-3',
            text: {
              en: 'Use the ideal gas law PV = Nk_BT to compute any one of P, V, T, N from the others, and state its epistemic status: an empirical law of the dilute classical regime, not a law of nature.',
              he: `להשתמש בחוק הגזים האידיאליים ${f('PV = Nk_BT')} כדי לחשב כל אחד מבין ${f('P, V, T, N')} מתוך האחרים, ולנסח את מעמדו האפיסטמי: חוק אמפירי של המשטר הדליל והקלאסי, ולא חוק טבע.`,
            },
          },
          {
            id: 'OBJ-2.1-4',
            text: {
              en: 'Explain the physical origin of the van der Waals constants a (mutual attraction lowers the pressure by a/v²) and b (excluded volume shifts v to v − b), and compute pressures from P = k_BT/(v − b) − a/v².',
              he: `להסביר את המקור הפיזיקלי של קבועי ואן דר ואלס ${f('a')} (משיכה הדדית מנמיכה את הלחץ ב-${f('a/v²')}) ו-${f('b')} (נפח מודר מסיט את ${f('v')} אל ${f('v − b')}), ולחשב לחצים מתוך ${f('P = k_BT/(v − b) − a/v²')}.`,
            },
          },
          {
            id: 'OBJ-2.1-5',
            text: {
              en: 'Derive the critical point (v_c, T_c, P_c) = (3b, 8a/(27k_Bb), a/(27b²)) from ∂P/∂v = 0 and ∂²P/∂v² = 0 on the critical isotherm, and explain why no pressure liquefies a gas above T_c.',
              he: `לגזור את הנקודה הקריטית ${f('(v_c, T_c, P_c) = (3b, 8a/(27k_Bb), a/(27b²))')} מתוך ${f('∂P/∂v = 0')} ו-${f('∂²P/∂v² = 0')} על האיזותרמה הקריטית, ולהסביר מדוע שום לחץ אינו מנזל גז מעל ${f('T_c')}.`,
            },
          },
          {
            id: 'OBJ-2.1-6',
            text: {
              en: 'Rewrite the van der Waals equation in reduced variables P_r = P/P_c, v_r = v/v_c, T_r = T/T_c to obtain the parameter-free law of corresponding states, and use the compressibility factor Z = Pv/(k_BT) to quantify how far a real gas is from ideal.',
              he: `לכתוב מחדש את משוואת ואן דר ואלס במשתנים מצומצמים ${f('P_r = P/P_c, v_r = v/v_c, T_r = T/T_c')} ולקבל את חוק המצבים המתאימים חסר הפרמטרים, ולהשתמש במקדם הדחיסות ${f('Z = Pv/(k_BT)')} כדי לכמת את מרחקו של גז ממשי מאידיאליות.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 3,
    part: 'statistical',
    title: { en: 'Probability and emergence', he: 'הסתברות והתהוות' },
    lessons: [
      {
        id: '3.1',
        title: { en: 'Order out of nothing but noise: random walks', he: 'סדר מתוך רעש בלבד: הילוכים אקראיים' },
        objectives: [
          {
            id: 'OBJ-3.1-1',
            text: {
              en: 'Model a random walk as a sum of independent steps and compute ⟨x_t⟩ = μ₁t and Var(x_t) = σ₁²t, hence the RMS spread σ₁√t, for any step distribution with finite variance.',
              he: `למדל הילוך אקראי כסכום של צעדים בלתי תלויים ולחשב ${f('⟨x_t⟩ = μ₁t')} ו-${f('Var(x_t) = σ₁²t')}, ומכאן את שורש ממוצע ריבוע הפיזור ${f('σ₁√t')}, עבור כל התפלגות צעדים בעלת שונות סופית.`,
            },
          },
          {
            id: 'OBJ-3.1-2',
            text: {
              en: 'Define the binomial distribution P(k) = C(n,k) p^k (1 − p)^(n−k), compute its mean np and variance np(1 − p), and map the ±1 coin walk onto it exactly.',
              he: `להגדיר את ההתפלגות הבינומית ${f('P(k) = C(n,k) p^k (1 − p)^(n−k)')}, לחשב את התוחלת ${f('np')} ואת השונות ${f('np(1 − p)')}, ולמפות עליה במדויק את הילוך המטבע ${f('±1')}.`,
            },
          },
          {
            id: 'OBJ-3.1-3',
            text: {
              en: 'State the central limit theorem with its hypotheses (independent, identically distributed steps of finite variance) and its conclusion, that (S_n − nμ)/(σ√n) approaches a standard Gaussian; identify which hypothesis fails in a given counterexample.',
              he: `לנסח את משפט הגבול המרכזי על הנחותיו (צעדים בלתי תלויים, בעלי אותה התפלגות ובעלי שונות סופית) ואת מסקנתו, ש-${f('(S_n − nμ)/(σ√n)')} שואף להתפלגות גאוסית סטנדרטית; ולזהות איזו הנחה מופרת בדוגמת נגד נתונה.`,
            },
          },
          {
            id: 'OBJ-3.1-4',
            text: {
              en: 'Apply the de Moivre–Laplace bridge (approximate the binomial pmf by a Gaussian of mean np and variance np(1 − p)) and state where the approximation is trustworthy.',
              he: `ליישם את הגשר של דה-מואבר-לפלס (קירוב פונקציית ההסתברות הבינומית בגאוסית בעלת תוחלת ${f('np')} ושונות ${f('np(1 − p)')}), ולנסח היכן הקירוב אמין.`,
            },
          },
          {
            id: 'OBJ-3.1-5',
            text: {
              en: 'Distinguish the standard deviation of one quantity from the standard error of an estimated mean, and absolute spread growing as √N from relative spread falling as N^(−1/2).',
              he: `להבחין בין סטיית התקן של גודל בודד לבין שגיאת התקן של תוחלת מוערכת, ובין פיזור מוחלט הגדל כמו ${f('√N')} לבין פיזור יחסי הדועך כמו ${f('N^(−1/2)')}.`,
            },
          },
          {
            id: 'OBJ-3.1-6',
            text: {
              en: 'Explain how a reproducible Gaussian profile emerges from an ensemble of individually unpredictable walkers, without invoking a restoring force or compensation.',
              he: 'להסביר כיצד פרופיל גאוסי בר-שחזור מתהווה מתוך צבר של הולכים שכל אחד מהם בלתי צפוי, בלי להיזקק לכוח מחזיר או לפיצוי.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 4,
    part: 'thermodynamics',
    title: { en: 'Pressure', he: 'לחץ' },
    lessons: [
      {
        id: '4.1',
        title: { en: 'The microscopic origin of pressure', he: 'המקור המיקרוסקופי של הלחץ' },
        objectives: [
          {
            id: 'OBJ-4.1-1',
            text: {
              en: 'Explain how a steady macroscopic pressure arises from discrete, irregular molecular impacts.',
              he: 'להסביר כיצד לחץ מאקרוסקופי יציב נובע מפגיעות מולקולריות בדידות ולא סדירות.',
            },
          },
          {
            id: 'OBJ-4.1-2',
            text: {
              en: 'Derive P = N k_B T / V from the momentum that particles transfer to a wall.',
              he: `לגזור את ${f('P = N k_B T / V')} מהתנע שחלקיקים מעבירים לדופן.`,
            },
          },
          {
            id: 'OBJ-4.1-3',
            text: {
              en: 'Distinguish temperature (mean energy per particle) from internal energy (total energy).',
              he: 'להבחין בין טמפרטורה (אנרגיה ממוצעת לחלקיק) לבין אנרגיה פנימית (אנרגיה כוללת).',
            },
          },
          {
            id: 'OBJ-4.1-4',
            text: {
              en: 'Predict how relative pressure fluctuations scale with particle number, and justify N^(-1/2).',
              he: `לחזות כיצד הפלוקטואציות היחסיות של הלחץ תלויות במספר החלקיקים, ולנמק את החוק ${f('N^(-1/2)')}.`,
            },
          },
          {
            id: 'OBJ-4.1-5',
            text: {
              en: 'State the assumptions of the ideal-gas kinetic model and the conditions under which it fails.',
              he: 'לנסח את הנחות המודל הקינטי של הגז האידיאלי ואת התנאים שבהם הוא נכשל.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 5,
    part: 'thermodynamics',
    title: { en: 'Work and thermodynamic paths', he: 'עבודה ומסלולים תרמודינמיים' },
    lessons: [
      {
        id: '5.1',
        title: { en: 'Same start, same finish, different bill: work and paths', he: 'אותה התחלה, אותו סוף, חשבון אחר: עבודה ומסלולים' },
        objectives: [
          {
            id: 'OBJ-5.1-1',
            text: {
              en: 'Distinguish state functions from path functions, and identify which of U, Q, W is which.',
              he: `להבחין בין פונקציות מצב לפונקציות מסלול, ולזהות מי מבין ${f('U, Q, W')} שייך לכל קבוצה.`,
            },
          },
          {
            id: 'OBJ-5.1-2',
            text: {
              en: 'Compute the work done on a gas along an arbitrary quasistatic path as W_on = −∫P dV.',
              he: `לחשב את העבודה הנעשית על גז לאורך מסלול כמו-סטטי כלשהו לפי ${f('W_on = −∫P dV')}.`,
            },
          },
          {
            id: 'OBJ-5.1-3',
            text: {
              en: 'Apply the first law dU = δQ + δW_on with a consistent sign convention.',
              he: `ליישם את החוק הראשון ${f('dU = δQ + δW_on')} במוסכמת סימנים עקבית.`,
            },
          },
          {
            id: 'OBJ-5.1-4',
            text: {
              en: 'Explain why δQ and δW are inexact differentials while dU is exact.',
              he: `להסביר מדוע ${f('δQ')} ו-${f('δW')} הם דיפרנציאלים לא מדויקים ואילו ${f('dU')} הוא דיפרנציאל מדויק.`,
            },
          },
          {
            id: 'OBJ-5.1-5',
            text: {
              en: 'Contrast quasistatic and irreversible processes, and say when the area under a P–V curve is the work.',
              he: `להנגיד תהליכים כמו-סטטיים ובלתי הפיכים, ולומר מתי השטח מתחת לעקומת ${f('P–V')} הוא העבודה.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 6,
    part: 'thermodynamics',
    title: { en: 'Thermodynamic processes', he: 'תהליכים תרמודינמיים' },
    lessons: [
      {
        id: '6.1',
        title: {
          en: 'Two ways to double a volume: thermodynamic processes',
          he: 'שתי דרכים להכפיל נפח: תהליכים תרמודינמיים',
        },
        objectives: [
          {
            id: 'OBJ-6.1-1',
            text: {
              en: 'Identify the four quasistatic process families and give the first-law signature of each.',
              he: 'לזהות את ארבע משפחות התהליכים הכמו-סטטיים ולתת לכל אחת מהן את חתימתה בחוק הראשון.',
            },
          },
          {
            id: 'OBJ-6.1-2',
            text: {
              en: 'Derive P V^γ = constant for a quasistatic adiabatic process of an ideal gas.',
              he: `לגזור ש-${f('P V^γ')} קבוע עבור תהליך אדיאבטי כמו-סטטי של גז אידיאלי.`,
            },
          },
          {
            id: 'OBJ-6.1-3',
            text: {
              en: 'Relate C_V, C_P and γ for an ideal gas, and explain physically why C_P exceeds C_V.',
              he: `לקשור בין ${f('C_V')}, ${f('C_P')} ו-${f('γ')} עבור גז אידיאלי, ולהסביר פיזיקלית מדוע ${f('C_P')} גדול מ-${f('C_V')}.`,
            },
          },
          {
            id: 'OBJ-6.1-4',
            text: {
              en: 'Compute the work in an irreversible process from the pressure acting at the boundary.',
              he: 'לחשב את העבודה בתהליך בלתי הפיך מתוך הלחץ הפועל על הגבול.',
            },
          },
          {
            id: 'OBJ-6.1-5',
            text: {
              en: 'Analyse the free expansion, and explain why it is adiabatic yet does not obey P V^γ = constant.',
              he: `לנתח את ההתפשטות החופשית, ולהסביר מדוע היא אדיאבטית ובכל זאת אינה מקיימת ש-${f('P V^γ')} קבוע.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 7,
    part: 'thermodynamics',
    title: { en: 'The second law and heat engines', he: 'החוק השני ומנועי חום' },
    lessons: [
      {
        id: '7.1',
        title: {
          en: 'The ocean is enormous and useless: the second law and heat engines',
          he: 'האוקיינוס עצום וחסר תועלת: החוק השני ומנועי חום',
        },
        objectives: [
          {
            id: 'OBJ-7.1-1',
            text: {
              en: 'State the Kelvin and Clausius forms of the second law and show that violating either one lets you violate the other.',
              he: 'לנסח את צורות קלווין וקלאוזיוס של החוק השני ולהראות שהפרת אחת מהן מאפשרת להפר גם את השנייה.',
            },
          },
          {
            id: 'OBJ-7.1-2',
            text: {
              en: 'Explain why a cyclic engine is forced to reject heat, and why the restriction is about cycles rather than about any single process.',
              he: 'להסביר מדוע מנוע מחזורי נאלץ לפלוט חום, ומדוע ההגבלה עוסקת במחזורים ולא בתהליך יחיד כלשהו.',
            },
          },
          {
            id: 'OBJ-7.1-3',
            text: {
              en: "Prove Carnot's theorem, and identify the step at which the working substance drops out of the argument.",
              he: 'להוכיח את משפט קרנו, ולזהות את השלב שבו חומר העבודה נושר מן הטיעון.',
            },
          },
          {
            id: 'OBJ-7.1-4',
            text: {
              en: 'Compute the Carnot efficiency 1 − T_c/T_h and use it as a bound on a real engine rather than as a prediction of its performance.',
              he: `לחשב את נצילות קרנו ${f('1 − T_c/T_h')} ולהשתמש בה כחסם על מנוע ממשי ולא כתחזית לביצועיו.`,
            },
          },
          {
            id: 'OBJ-7.1-5',
            text: {
              en: 'Analyse refrigerators and heat pumps, compute a coefficient of performance, and explain why a value above 1 violates nothing.',
              he: `לנתח מקררים ומשאבות חום, לחשב מקדם ביצועים, ולהסביר מדוע ערך הגדול מ-${f('1')} אינו מפר דבר.`,
            },
          },
          {
            id: 'OBJ-7.1-6',
            text: {
              en: "Explain how a reversible engine's heat ratio defines an absolute temperature scale that refers to no material at all.",
              he: 'להסביר כיצד יחס החומים של מנוע הפיך מגדיר סולם טמפרטורה מוחלט שאינו מתייחס לשום חומר.',
            },
          },
          {
            id: 'OBJ-7.1-7',
            text: {
              en: "Locate where an engine's lost work goes when its thermal contact is imperfect, and quantify it as entropy produced.",
              he: 'לאתר לאן הולכת העבודה האבודה של מנוע כאשר המגע התרמי שלו אינו מושלם, ולכמת אותה כאנטרופיה מיוצרת.',
            },
          },
          {
            id: 'OBJ-7.1-8',
            text: {
              en: 'Identify the common sources of irreversibility — heat crossing a finite temperature difference, friction, unrestrained expansion, mixing — and use the Kelvin or Clausius statement to show why none of them can be undone without trace.',
              he: 'לזהות את המקורות הנפוצים לאי-הפיכות — חום החוצה הפרש טמפרטורות סופי, חיכוך, התפשטות בלתי מרוסנת, ערבוב — ולהשתמש בניסוח קלווין או בניסוח קלאוזיוס כדי להראות מדוע אף אחד מהם אינו ניתן לביטול בלי להשאיר עקבות.',
            },
          },
          {
            id: 'OBJ-7.1-9',
            text: {
              en: 'Derive the Clausius inequality, show that it makes the integral of δQ_rev/T path-independent, and use the resulting state function S to compute entropy changes of an ideal gas, a reservoir and a body of constant heat capacity.',
              he: `לגזור את אי-שוויון קלאוזיוס, להראות שהוא הופך את האינטגרל של ${f('δQ_rev/T')} לבלתי תלוי במסלול, ולהשתמש בפונקציית המצב ${f('S')} המתקבלת כדי לחשב שינויי אנטרופיה של גז אידיאלי, של מאגר חום ושל גוף בעל קיבול חום קבוע.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 8,
    part: 'statistical',
    title: { en: 'Entropy and multiplicity', he: 'אנטרופיה וריבוי מצבים' },
    lessons: [
      {
        id: '8.1',
        title: { en: 'Nothing forbids the corner: entropy and multiplicity', he: 'שום דבר אינו אוסר את הפינה: אנטרופיה וריבוי מצבים' },
        objectives: [
          {
            id: 'OBJ-8.1-1',
            text: {
              en: 'Explain why an isolated system\'s drift toward equilibrium is a statement about counting microstates, not a mechanical law, and why time-reversible dynamics is fully consistent with it.',
              he: 'להסביר מדוע הנטייה של מערכת מבודדת לכיוון שיווי משקל היא טענה על ספירת מיקרו-מצבים, ולא חוק מכני, ומדוע דינמיקה הפיכה בזמן עקבית לחלוטין עמה.',
            },
          },
          {
            id: 'OBJ-8.1-2',
            text: {
              en: 'State the fundamental assumption of statistical mechanics — equal a priori probability of accessible microstates — and identify it correctly as a postulate, not a derived theorem.',
              he: 'לנסח את הנחת היסוד של המכניקה הסטטיסטית — הסתברות אפריורית שווה למיקרו-מצבים נגישים — ולזהות אותה נכונה כהנחת יסוד, לא כמשפט נגזר.',
            },
          },
          {
            id: 'OBJ-8.1-3',
            text: {
              en: 'Compute the multiplicity Ω(N, n) of a two-state system, explain why the even split dominates, and state how the peak\'s relative width scales as N^(−1/2).',
              he: `לחשב את ריבוי המצבים ${f('Ω(N, n)')} של מערכת דו-מצבית, להסביר מדוע החלוקה השווה שולטת, ולנסח כיצד הרוחב היחסי של השיא מתנהג כמו ${f('N^(−1/2)')}.`,
            },
          },
          {
            id: 'OBJ-8.1-4',
            text: {
              en: 'Derive the Boltzmann entropy S = k_B ln Ω and explain why the logarithm is required for entropy to be additive across independent subsystems.',
              he: `לגזור את אנטרופיית בולצמן ${f('S = k_B ln Ω')} ולהסביר מדוע הלוגריתם נדרש כדי שהאנטרופיה תהיה אדיטיבית על פני תת-מערכות בלתי תלויות.`,
            },
          },
          {
            id: 'OBJ-8.1-5',
            text: {
              en: 'Use Stirling\'s approximation to connect microscopic counting to macroscopic, extensive thermodynamics, and state the size of the logarithmic and 1/(12N) corrections it neglects.',
              he: `להשתמש בקירוב סטירלינג כדי לקשר בין ספירה מיקרוסקופית לתרמודינמיקה מאקרוסקופית ואקסטנסיבית, ולנסח את גודל התיקון הלוגריתמי ותיקון ${f('1/(12N)')} שהוא מזניח.`,
            },
          },
          {
            id: 'OBJ-8.1-6',
            text: {
              en: 'Distinguish entropy as a count of accessible microstates from "disorder," and state correctly which entropy the second law requires to increase.',
              he: 'להבחין בין אנטרופיה כספירה של מיקרו-מצבים נגישים לבין "אי-סדר", ולנסח נכונה איזו אנטרופיה מחייב החוק השני שתגדל.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 9,
    part: 'thermodynamics',
    title: { en: 'The fundamental relation', he: 'היחס היסודי' },
    lessons: [
      {
        id: '9.1',
        title: { en: 'Why temperatures, not energies? The fundamental relation', he: 'מדוע טמפרטורות ולא אנרגיות? היחס היסודי' },
        objectives: [
          {
            id: 'OBJ-9.1-1',
            text: {
              en: 'State the entropy postulates (S is extensive and additive, increasing in U, concave, and maximised over unconstrained variables at equilibrium), classify them as model assumptions, and explain how both Clausius and Boltzmann entropies satisfy them.',
              he: `לנסח את הנחות היסוד של האנטרופיה (${f('S')} אקסטנסיבית ואדיטיבית, עולה עם ${f('U')}, קעורה, ומקסימלית ביחס למשתנים שאינם מאולצים בשיווי משקל), לסווג אותן כהנחות מודל, ולהסביר כיצד אנטרופיית קלאוזיוס ואנטרופיית בולצמן מקיימות אותן.`,
            },
          },
          {
            id: 'OBJ-9.1-2',
            text: {
              en: 'Define temperature, pressure and chemical potential as slopes of the entropy surface — 1/T = (∂S/∂U)_{V,N}, P/T = (∂S/∂V)_{U,N}, −μ/T = (∂S/∂N)_{U,V} — and extract them numerically from a tabulated S(U, V, N).',
              he: `להגדיר טמפרטורה, לחץ ופוטנציאל כימי כשיפועים של משטח האנטרופיה — ${f('1/T = (∂S/∂U)_{V,N}')}, ${f('P/T = (∂S/∂V)_{U,N}')}, ${f('−μ/T = (∂S/∂N)_{U,V}')} — ולחלץ אותם נומרית מתוך ${f('S(U, V, N)')} הנתונה בטבלה.`,
            },
          },
          {
            id: 'OBJ-9.1-3',
            text: {
              en: 'Derive the equal-slope equilibrium conditions by maximising S_tot under U_A + U_B = const (and the volume and particle counterparts), predict flow directions from slope inequalities, and explain why temperatures equalise while energies generally do not.',
              he: `לגזור את תנאי שיווי המשקל של שיפועים שווים על ידי מקסום ${f('S_tot')} תחת ${f('U_A + U_B = const')} (ואת הגרסאות עבור ${f('V')} ו-${f('N')}), לחזות כיווני זרימה מתוך אי-שוויונות בין שיפועים, ולהסביר מדוע טמפרטורות משתוות בעוד שאנרגיות בדרך כלל אינן משתוות.`,
            },
          },
          {
            id: 'OBJ-9.1-4',
            text: {
              en: 'Derive the Euler relation U = T S − P V + μ N from extensivity alone, and from it the Gibbs–Duhem relation S dT − V dP + N dμ = 0.',
              he: `לגזור את יחס אוילר ${f('U = T S − P V + μ N')} מאקסטנסיביות בלבד, וממנו את יחס גיבס–דוהם ${f('S dT − V dP + N dμ = 0')}.`,
            },
          },
          {
            id: 'OBJ-9.1-5',
            text: {
              en: 'Connect concavity of S to stability — C_V ≥ 0 and κ_T ≥ 0 — and describe the runaway that a convex patch allows.',
              he: `לקשר את הקעירות של ${f('S')} ליציבות — ${f('C_V ≥ 0')} ו-${f('κ_T ≥ 0')} — ולתאר את הבריחה שטלאי קמור היה מאפשר.`,
            },
          },
          {
            id: 'OBJ-9.1-6',
            text: {
              en: 'Compute entropy produced in thermal contact across a finite temperature difference, ΔS_tot = C_A ln(T_eq/T_A0) + C_B ln(T_eq/T_B0) > 0, and in free expansion, ΔS = N k_B ln(V_2/V_1), distinguishing entropy that flows from entropy that is produced.',
              he: `לחשב את ייצור האנטרופיה במגע תרמי על פני הפרש טמפרטורות סופי, ${f('ΔS_tot = C_A ln(T_eq/T_A0) + C_B ln(T_eq/T_B0) > 0')}, ובהתפשטות חופשית, ${f('ΔS = N k_B ln(V_2/V_1)')}, ולהבחין בין אנטרופיה הזורמת לבין אנטרופיה המיוצרת.`,
            },
          },
          {
            id: 'OBJ-9.1-7',
            text: {
              en: 'Use the Einstein solid S(U, n) to predict the equilibrium energy partition between unequal solids, test it against the quantum-exchange simulation of lesson 1.1 with an exact entropy ledger, and state what the ledger’s rise does and does not prove.',
              he: `להשתמש ב-${f('S(U, n)')} של מוצק איינשטיין כדי לחזות את חלוקת האנרגיה בשיווי משקל בין מוצקים שאינם שווים בגודלם, לבדוק אותה מול סימולציית החלפת הקוונטים של שיעור 1.1 באמצעות מאזן אנטרופיה מדויק, ולנסח מה עליית המאזן מוכיחה ומה אינה מוכיחה.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 10,
    part: 'thermodynamics',
    title: { en: 'Thermodynamic potentials', he: 'פוטנציאלים תרמודינמיים' },
    lessons: [
      {
        id: '10.1',
        title: { en: 'Three tables for one world: thermodynamic potentials', he: 'שלוש טבלאות לעולם אחד: פוטנציאלים תרמודינמיים' },
        objectives: [
          {
            id: 'OBJ-10.1-1',
            text: {
              en: 'Construct H = U + PV, F = U − TS and G = U − TS + PV as Legendre transforms of U(S, V, N) and write each differential (dH = T dS + V dP + μ dN; dF = −S dT − P dV + μ dN; dG = −S dT + V dP + μ dN).',
              he: `לבנות את ${f('H = U + PV')}, את ${f('F = U − TS')} ואת ${f('G = U − TS + PV')} כהתמרות לז'נדר של ${f('U(S, V, N)')} ולכתוב את הדיפרנציאל של כל אחד מהם (${f('dH = T dS + V dP + μ dN')}; ${f('dF = −S dT − P dV + μ dN')}; ${f('dG = −S dT + V dP + μ dN')}).`,
            },
          },
          {
            id: 'OBJ-10.1-2',
            text: {
              en: 'Identify the natural variables of U, H, F and G and select the potential matched to a stated constraint — isolated → S max; fixed T, V → F min; fixed T, P → G min; throttling → H conserved.',
              he: `לזהות את המשתנים הטבעיים של ${f('U, H, F, G')} ולבחור את הפוטנציאל המתאים לאילוץ נתון — מערכת מבודדת ← ${f('S')} מקסימלית; ${f('T, V')} קבועים ← ${f('F')} מינימלית; ${f('T, P')} קבועים ← ${f('G')} מינימלית; חניקה ← ${f('H')} נשמרת.`,
            },
          },
          {
            id: 'OBJ-10.1-3',
            text: {
              en: 'Derive dF ≤ 0 at fixed T, V (and dG ≤ 0 at fixed T, P) from the second law applied to system plus reservoir, and account for what pays when U rises while F falls.',
              he: `לגזור את ${f('dF ≤ 0')} כאשר ${f('T, V')} קבועים (ואת ${f('dG ≤ 0')} כאשר ${f('T, P')} קבועים) מן החוק השני המופעל על המערכת יחד עם מאגר החום, ולהסביר מה מממן את העלייה ב-${f('U')} בזמן ש-${f('F')} יורדת.`,
            },
          },
          {
            id: 'OBJ-10.1-4',
            text: {
              en: 'State the four Maxwell relations as equalities of mixed partials of U, H, F and G, and verify one numerically as a cross-derivative gap.',
              he: `לנסח את ארבעת יחסי מקסוול כשוויונות בין נגזרות מעורבות של ${f('U, H, F, G')}, ולאמת אחד מהם נומרית כפער בין נגזרות צולבות.`,
            },
          },
          {
            id: 'OBJ-10.1-5',
            text: {
              en: 'Use (∂S/∂V)_T = (∂P/∂T)_V to obtain an entropy change from pressure-gauge and thermometer data, ΔS = ∫(∂P/∂T)_V dV at fixed T.',
              he: `להשתמש ב-${f('(∂S/∂V)_T = (∂P/∂T)_V')} כדי לקבל שינוי אנטרופיה מנתוני מד לחץ ומדחום, ${f('ΔS = ∫(∂P/∂T)_V dV')} בטמפרטורה קבועה.`,
            },
          },
          {
            id: 'OBJ-10.1-6',
            text: {
              en: 'Explain geometrically why the Legendre transform of a strictly convex (or concave) function preserves all information, via the envelope of its tangent lines.',
              he: "להסביר גאומטרית מדוע התמרת לז'נדר של פונקציה קמורה (או קעורה) ממש שומרת את כל המידע, באמצעות המעטפת של הישרים המשיקים לה.",
            },
          },
          {
            id: 'OBJ-10.1-7',
            text: {
              en: 'Apply ΔH = Q_P to isobaric heating and throttling bookkeeping, and state precisely when ΔH = Q fails (work other than P dV present, or P not constant).',
              he: `ליישם את ${f('ΔH = Q_P')} לחימום איזוברי ולמאזן חניקה, ולנסח במדויק מתי ${f('ΔH = Q')} נכשל (כשקיימת עבודה שאינה ${f('P dV')}, או כש-${f('P')} אינו קבוע).`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 11,
    part: 'statistical',
    title: { en: 'Statistical ensembles', he: 'צברים סטטיסטיים' },
    lessons: [
      {
        id: '11.1',
        title: { en: 'Equal for the whole, exponential for the part: statistical ensembles', he: 'שווה לשלם, מעריכי לחלק: צברים סטטיסטיים' },
        objectives: [
          {
            id: 'OBJ-11.1-1',
            text: {
              en: 'State what the microcanonical and canonical ensembles each describe (an isolated system at fixed total energy; a subsystem exchanging energy with a bath) and which probability rule applies to each — equal weights 1/Ω, or P_s = exp(−E_s/(k_B T))/Z.',
              he: `לנסח מה מתאר כל אחד מן הצברים, המיקרו-קנוני והקנוני (מערכת מבודדת באנרגיה כוללת קבועה; תת-מערכת המחליפה אנרגיה עם אמבט), ואיזה כלל הסתברות חל על כל אחד — משקלות שווים ${f('1/Ω')}, או ${f('P_s = exp(−E_s/(k_B T))/Z')}.`,
            },
          },
          {
            id: 'OBJ-11.1-2',
            text: {
              en: 'Derive P(s) ∝ Ω_bath(U_tot − E_s) from the equal-probability postulate by counting alone, and explain why this form is exact for a bath of any size.',
              he: `לגזור את ${f('P(s) ∝ Ω_bath(U_tot − E_s)')} מהנחת ההסתברות השווה בספירה בלבד, ולהסביר מדוע הצורה הזאת מדויקת לאמבט בכל גודל.`,
            },
          },
          {
            id: 'OBJ-11.1-3',
            text: {
              en: 'Derive the Boltzmann distribution P_s = exp(−β E_s)/Z by expanding ln Ω_bath to first order, stating both hypotheses (E_s ≪ U_bath; negligible bath curvature) and identifying what breaks when they fail.',
              he: `לגזור את התפלגות בולצמן ${f('P_s = exp(−β E_s)/Z')} בפיתוח ${f('ln Ω_bath')} לסדר ראשון, לנסח את שתי ההנחות (${f('E_s ≪ U_bath')}; עקמומיות האמבט זניחה) ולזהות מה נשבר כשהן אינן מתקיימות.`,
            },
          },
          {
            id: 'OBJ-11.1-4',
            text: {
              en: 'Explain how "every accessible microstate is equally probable" and "high-energy states are exponentially rare" are both true at once — equal weights govern the isolated composite, while the exponential governs the subsystem marginal.',
              he: 'להסביר כיצד "כל המיקרו-מצבים הנגישים שווי הסתברות" ו"מצבים בעלי אנרגיה גבוהה נדירים מעריכית" נכונים שניהם בו-זמנית — משקלות שווים שולטים בשלם המבודד, והשקלול המעריכי שולט בהתפלגות השולית של תת-המערכת.',
            },
          },
          {
            id: 'OBJ-11.1-5',
            text: {
              en: 'Identify β = 1/(k_B T) as the bath slope ∂(ln Ω_bath)/∂U (inherited by any system touching the bath) and compute it exactly and by finite difference for an Einstein-solid bath, in units of J^(−1).',
              he: `לזהות את ${f('β = 1/(k_B T)')} כשיפוע ${f('∂(ln Ω_bath)/∂U')} של האמבט (שכל מערכת הנוגעת בו יורשת), ולחשב אותו במדויק ובהפרש סופי עבור אמבט איינשטיין, ביחידות ${f('J^(−1)')}.`,
            },
          },
          {
            id: 'OBJ-11.1-6',
            text: {
              en: 'Quantify the finite-bath error: show that the leading correction to ln P_s is −E_s²/(2 k_B T² C_bath) ∝ 1/N_bath and verify it against exact enumeration, giving the infinite-bath approximation a measurable error bar.',
              he: `לכמת את השגיאה של אמבט סופי: להראות שהתיקון המוביל ל-${f('ln P_s')} הוא ${f('−E_s²/(2 k_B T² C_bath) ∝ 1/N_bath')} ולאמת זאת מול ספירה מדויקת, כך שלקירוב האמבט האינסופי יש פס שגיאה מדיד.`,
            },
          },
          {
            id: 'OBJ-11.1-7',
            text: {
              en: 'Solve the two-level system completely — occupations p_0 and p_1, mean energy ⟨E⟩ = Δ/(exp(Δ/(k_B T)) + 1), and the T → 0 and T → ∞ limits — explaining why positive temperature never inverts populations.',
              he: `לפתור את המערכת הדו-רמתית במלואה — האכלוסים ${f('p_0')} ו-${f('p_1')}, האנרגיה הממוצעת ${f('⟨E⟩ = Δ/(exp(Δ/(k_B T)) + 1)')}, והגבולות ${f('T → 0')} ו-${f('T → ∞')} — ולהסביר מדוע טמפרטורה חיובית לעולם אינה הופכת אוכלוסיות.`,
            },
          },
          {
            id: 'OBJ-11.1-8',
            text: {
              en: 'Transfer the Boltzmann factor (including level degeneracies g_k) to new contexts — the barometric formula exp(−m g h/(k_B T)), Arrhenius rates and crystal vacancies, and atomic/molecular excitation ratios.',
              he: `ליישם את גורם בולצמן (כולל ניוון רמות ${f('g_k')}) בהקשרים חדשים — הנוסחה הברומטרית ${f('exp(−m g h/(k_B T))')}, קצבי ארניוס ופגמי היעדרות בגביש, ויחסי עירור אטומיים ומולקולריים.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 12,
    part: 'statistical',
    title: { en: 'Partition functions', he: 'פונקציות החלוקה' },
    lessons: [
      {
        id: '12.1',
        title: { en: 'Everything from one sum: partition functions', he: 'הכול מסכום אחד: פונקציות החלוקה' },
        objectives: [
          {
            id: 'OBJ-12.1-1',
            text: {
              en: 'Compute Z = Σ exp(−E_s / k_B T) for a system with given levels, and explain why the normalization determines everything — derivatives of ln Z with respect to β are the cumulants of the energy distribution.',
              he: `לחשב את ${f('Z = Σ exp(−E_s / k_B T)')} עבור מערכת בעלת רמות נתונות, ולהסביר מדוע הנרמול קובע הכול — הנגזרות של ${f('ln Z')} לפי ${f('β')} הן הקומולנטים של התפלגות האנרגיה.`,
            },
          },
          {
            id: 'OBJ-12.1-2',
            text: {
              en: 'Derive U = −∂(ln Z)/∂β and apply it analytically and numerically to the two-level system, the paramagnet, and the harmonic oscillator.',
              he: `לגזור את הקשר ${f('U = −∂(ln Z)/∂β')} וליישם אותו אנליטית ונומרית על המערכת הדו-רמתית, על הפרמגנט ועל המתנד ההרמוני.`,
            },
          },
          {
            id: 'OBJ-12.1-3',
            text: {
              en: 'Prove Var(E) = ∂²(ln Z)/∂β² = k_B T² C_V, and show that the relative energy fluctuation of N independent subsystems scales as N^(−1/2).',
              he: `להוכיח ש-${f('Var(E) = ∂²(ln Z)/∂β² = k_B T² C_V')}, ולהראות שהפלוקטואציה היחסית באנרגיה של ${f('N')} תת-מערכות בלתי תלויות דועכת כמו ${f('N^(−1/2)')}.`,
            },
          },
          {
            id: 'OBJ-12.1-4',
            text: {
              en: 'Derive F = −k_B T ln Z by checking it against F = U − TS and S = −(∂F/∂T)_V, and classify it as a theorem connecting the canonical ensemble to thermodynamics rather than a definition.',
              he: `לגזור את הקשר ${f('F = −k_B T ln Z')} תוך בדיקתו מול ${f('F = U − TS')} ו-${f('S = −(∂F/∂T)_V')}, ולסווג אותו כמשפט המקשר בין הצבר הקנוני לתרמודינמיקה ולא כהגדרה.`,
            },
          },
          {
            id: 'OBJ-12.1-5',
            text: {
              en: 'Reconstruct U(T), S(T), F(T), and C_V(T) from Z by controlled numerical differentiation; state and verify the stencil order, and explain the truncation–roundoff trade-off in choosing the step.',
              he: `לשחזר את ${f('U(T), S(T), F(T), C_V(T)')} מתוך ${f('Z')} בגזירה נומרית מבוקרת; לנסח ולאמת את סדר נוסחת ההפרשים, ולהסביר את האיזון בין שגיאת קטיעה לשגיאת עיגול בבחירת הצעד.`,
            },
          },
          {
            id: 'OBJ-12.1-6',
            text: {
              en: 'Use Z_N = z^N for independent distinguishable subsystems to solve the ideal paramagnet — M = Nμ tanh(μB / k_B T), the Curie limit M = Nμ²B / (k_B T), saturation M → Nμ, and the Schottky peak.',
              he: `להשתמש ב-${f('Z_N = z^N')} עבור תת-מערכות בלתי תלויות הניתנות להבחנה כדי לפתור את הפרמגנט האידיאלי — ${f('M = Nμ tanh(μB / k_B T)')}, גבול קירי ${f('M = Nμ²B / (k_B T)')}, רוויה ${f('M → Nμ')} ושיא שוטקי.`,
            },
          },
          {
            id: 'OBJ-12.1-7',
            text: {
              en: 'Read the paramagnet S(U) dome — β = (1/k_B) ∂S/∂U crosses zero at the peak and turns negative beyond it — and predict that an inverted population gives heat to any positive-temperature body, so negative temperature is hotter than T = ∞, not colder than absolute zero.',
              he: `לקרוא את כיפת ${f('S(U)')} של הפרמגנט — הטמפרטורה ההופכית ${f('β = (1/k_B) ∂S/∂U')} חוצה את האפס בפסגה ונעשית שלילית מעבר לה — ולנבא שאוכלוסייה הפוכה מוסרת חום לכל גוף בטמפרטורה חיובית, כך שטמפרטורה שלילית חמה יותר מ-${f('T = ∞')} ולא קרה יותר מן האפס המוחלט.`,
            },
          },
          {
            id: 'OBJ-12.1-8',
            text: {
              en: 'Recover equipartition, U → k_B T, as the high-temperature limit of the quantum harmonic oscillator, predict exponential freeze-out of C_V when k_B T ≪ ħω, and derive the Sackur–Tetrode ideal-gas entropy with the Gibbs 1/N! factor.',
              he: `לשחזר את חלוקת האנרגיה השווה, ${f('U → k_B T')}, כגבול הטמפרטורה הגבוהה של המתנד ההרמוני הקוונטי, לנבא קפיאה מעריכית של ${f('C_V')} כאשר ${f('k_B T ≪ ħω')}, ולגזור את אנטרופיית סאקור–טטרודה של גז אידיאלי עם גורם גיבס ${f('1/N!')}.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 13,
    part: 'advanced',
    title: { en: 'Chemical potential', he: 'פוטנציאל כימי' },
    lessons: [
      {
        id: '13.1',
        title: { en: 'What do particles flow down? Chemical potential', he: 'במורד מה זורמים חלקיקים? פוטנציאל כימי' },
        objectives: [
          {
            id: 'OBJ-13.1-1',
            text: {
              en: 'Define μ = −T (∂S/∂N) at fixed U and V, and evaluate it numerically for S(U, V, N) — in particular the Sackur–Tetrode gas, whose chemical potential is k_B T ln(n/n_Q).',
              he: `להגדיר ${f('μ = −T (∂S/∂N)')} ב-${f('U')} וב-${f('V')} קבועים, ולחשב אותו נומרית עבור ${f('S(U, V, N)')} — ובפרט עבור גז סאקור–טטרודה, שהפוטנציאל הכימי שלו הוא ${f('k_B T ln(n/n_Q)')}.`,
            },
          },
          {
            id: 'OBJ-13.1-2',
            text: {
              en: 'Show that μ = (∂G/∂N) at fixed T and P agrees with the entropic definition, and explain why G = μ N for a one-component system (the Euler relation) while F is not μ N.',
              he: `להראות כי ${f('μ = (∂G/∂N)')} ב-${f('T')} וב-${f('P')} קבועים מתלכד עם ההגדרה האנטרופית, ולהסביר מדוע ${f('G = μ N')} עבור מערכת חד-רכיבית (יחס אוילר) בעוד ש-${f('F')} אינה ${f('μ N')}.`,
            },
          },
          {
            id: 'OBJ-13.1-3',
            text: {
              en: 'Predict the direction of particle flow from the chemical potentials alone, including cases where the flow runs against the concentration difference or continues between systems with equal energy per particle.',
              he: 'לחזות את כיוון זרימת החלקיקים מתוך הפוטנציאלים הכימיים בלבד, כולל מקרים שבהם הזרימה מתרחשת בניגוד להפרש הריכוזים או נמשכת בין מערכות בעלות אנרגיה שווה לחלקיק.',
            },
          },
          {
            id: 'OBJ-13.1-4',
            text: {
              en: 'Derive equal μ, at a common temperature, as the equilibrium condition for particle exchange by maximizing S_tot under N_1 + N_2 = const, and show that particles flow from high μ to low μ.',
              he: `לגזור שוויון ${f('μ')}, בטמפרטורה משותפת, כתנאי שיווי המשקל להחלפת חלקיקים באמצעות מקסום ${f('S_tot')} תחת ${f('N_1 + N_2 = const')}, ולהראות שחלקיקים זורמים מ-${f('μ')} גבוה ל-${f('μ')} נמוך.`,
            },
          },
          {
            id: 'OBJ-13.1-5',
            text: {
              en: 'Use μ = k_B T ln(n/n_Q) + u_ext for the ideal gas to re-derive the barometric formula as a constant-μ condition, and reconcile it with the Boltzmann-factor derivation.',
              he: `להשתמש ב-${f('μ = k_B T ln(n/n_Q) + u_ext')} עבור הגז האידיאלי כדי לגזור מחדש את הנוסחה הברומטרית כתנאי של ${f('μ')} קבוע, וליישב אותה עם הגזירה מתוך גורם בולצמן.`,
            },
          },
          {
            id: 'OBJ-13.1-6',
            text: {
              en: 'State the grand-canonical weight P(s) ∝ exp(−(E_s − μ N_s)/(k_B T)) with its hypotheses, and apply it to one adsorption site to obtain the occupation 1/(exp((ε − μ)/(k_B T)) + 1) and the Langmuir isotherm.',
              he: `לנסח את המשקל הגרנד-קנוני ${f('P(s) ∝ exp(−(E_s − μ N_s)/(k_B T))')} על הנחותיו, ולהפעיל אותו על אתר ספיחה אחד לקבלת האכלוס ${f('1/(exp((ε − μ)/(k_B T)) + 1)')} ואיזותרמת לנגמיור.`,
            },
          },
          {
            id: 'OBJ-13.1-7',
            text: {
              en: 'Apply μ balance to a two-species reaction A ⇌ B (the law of mass action) and to osmotic equilibrium (van ’t Hoff, Π = n_s k_B T), stating the dilute limit each one needs.',
              he: `ליישם איזון ${f('μ')} על תגובה דו-רכיבית ${f('A ⇌ B')} (חוק פעולת המסה) ועל שיווי משקל אוסמוטי (חוק ואנט הוף, ${f('Π = n_s k_B T')}), ולציין את הגבול המהול שכל אחד מהם דורש.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 14,
    part: 'advanced',
    title: { en: 'Phase coexistence', he: 'דו-קיום פאזות' },
    lessons: [
      {
        id: '14.1',
        title: { en: 'Who decides where the flat line goes? Phase coexistence', he: 'מי קובע היכן עובר הקו האופקי? דו-קיום פאזות' },
        objectives: [
          {
            id: 'OBJ-14.1-1',
            text: {
              en: 'Identify the segment of a sub-critical van der Waals isotherm where (∂P/∂v)_T > 0, explain why mechanical stability forbids it, and locate the spinodal points where (∂P/∂v)_T changes sign.',
              he: `לזהות את הקטע באיזותרמת ואן דר ואלס תת-קריטית שבו ${f('(∂P/∂v)_T > 0')}, להסביר מדוע יציבות מכנית פוסלת אותו, ולאתר את נקודות הספינודל שבהן ${f('(∂P/∂v)_T')} משנה סימן.`,
            },
          },
          {
            id: 'OBJ-14.1-2',
            text: {
              en: 'State the coexistence conditions — equal T, equal P, and equal μ between the two phases — and derive the Maxwell equal-area construction as a theorem by integrating dμ = v dP along the isotherm.',
              he: `לנסח את תנאי הדו-קיום — שוויון ${f('T')}, שוויון ${f('P')} ושוויון ${f('μ')} בין שתי הפאזות — ולגזור את בניית שוויון השטחים של מקסוול כמשפט על ידי אינטגרציה של ${f('dμ = v dP')} לאורך האיזותרמה.`,
            },
          },
          {
            id: 'OBJ-14.1-3',
            text: {
              en: 'Compute (P_sat, v_liq, v_gas) at a given T for a van der Waals fluid and apply the lever rule x_gas = (v − v_liq)/(v_gas − v_liq) to find the phase fractions of a mixed state.',
              he: `לחשב את ${f('(P_sat, v_liq, v_gas)')} בטמפרטורה נתונה עבור זורם ואן דר ואלס, וליישם את כלל המנוף ${f('x_gas = (v − v_liq)/(v_gas − v_liq)')} למציאת שברי הפאזות של מצב מעורב.`,
            },
          },
          {
            id: 'OBJ-14.1-4',
            text: {
              en: 'Derive the Clausius–Clapeyron equation dP_sat/dT = L/(T (v_gas − v_liq)) from μ equality along the coexistence curve, and predict how the boiling point shifts with ambient pressure.',
              he: `לגזור את משוואת קלאוזיוס–קלפרון ${f('dP_sat/dT = L/(T (v_gas − v_liq))')} משוויון ${f('μ')} לאורך עקומת הדו-קיום, ולחזות כיצד נקודת הרתיחה מוסטת עם הלחץ הסביבתי.`,
            },
          },
          {
            id: 'OBJ-14.1-5',
            text: {
              en: 'Compute the latent heat L = T (s_gas − s_liq) from the van der Waals model, and extract the latent heat of water from published P_sat(T) data by a Clausius–Clapeyron fit with its assumptions and residuals audited.',
              he: `לחשב את החום הכמוס ${f('L = T (s_gas − s_liq)')} מתוך מודל ואן דר ואלס, ולחלץ את החום הכמוס של מים מנתוני ${f('P_sat(T)')} שפורסמו בהתאמת קלאוזיוס–קלפרון תוך בחינת הנחותיה ושאריותיה.`,
            },
          },
          {
            id: 'OBJ-14.1-6',
            text: {
              en: 'State the Gibbs phase rule F = C − P + 2, derive it by counting μ-equality constraints, and read F off each feature of a one-component phase diagram (area, curve, triple point, critical point).',
              he: `לנסח את כלל הפאזות של גיבס ${f('F = C − P + 2')}, לגזור אותו מספירת אילוצי שוויון ${f('μ')}, ולקרוא את ${f('F')} מכל מאפיין בדיאגרמת פאזות חד-רכיבית (שטח, עקומה, נקודה משולשת, נקודה קריטית).`,
            },
          },
          {
            id: 'OBJ-14.1-7',
            text: {
              en: 'Distinguish the binodal from the spinodal, explain why superheated and supercooled states between them are metastable and nucleation-limited, and state what the mean-field van der Waals model can and cannot predict.',
              he: 'להבחין בין הבינודל לספינודל, להסביר מדוע מצבים מחוממי-יתר ומקוררי-יתר שביניהם הם מטא-יציבים ומוגבלי גרעון, ולנסח מה מודל השדה הממוצע של ואן דר ואלס יכול ואינו יכול לחזות.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 15,
    part: 'advanced',
    title: { en: 'Phase transitions and the Ising model', he: 'מעברי פאזה ומודל איזינג' },
    lessons: [
      {
        id: '15.1',
        title: { en: 'Who chooses the direction? The Ising model', he: 'מי בוחר את הכיוון? מודל איזינג' },
        objectives: [
          {
            id: 'OBJ-15.1-1',
            text: {
              en: 'Write the Ising energy, define the order parameter m, and explain what it means for the up-down symmetry of the h = 0 model to be spontaneously broken.',
              he: `לכתוב את אנרגיית איזינג, להגדיר את פרמטר הסדר ${f('m')}, ולהסביר מה פירוש שבירה ספונטנית של סימטריית מעלה–מטה של המודל ב-${f('h = 0')}.`,
            },
          },
          {
            id: 'OBJ-15.1-2',
            text: {
              en: 'Derive the Metropolis rule A = min(1, e^(-ΔE/k_BT)) from detailed balance, and explain why the chain samples equilibrium rather than the magnet\'s real motion.',
              he: `לגזור את כלל מטרופוליס ${f('A = min(1, e^(-ΔE/k_BT))')} מאיזון מפורט, ולהסביר מדוע השרשרת דוגמת שיווי משקל ואינה מדמה את התנועה הממשית של המגנט.`,
            },
          },
          {
            id: 'OBJ-15.1-3',
            text: {
              en: 'Explain, from the free energy of a domain wall, why the one-dimensional Ising chain has no phase transition at any T > 0.',
              he: `להסביר, מהאנרגיה החופשית של קיר תחום, מדוע לשרשרת איזינג החד-ממדית אין מעבר פאזה בשום ${f('T > 0')}.`,
            },
          },
          {
            id: 'OBJ-15.1-4',
            text: {
              en: 'Derive the mean-field equation m = tanh((qJm + h)/k_BT) and its T_c = qJ/k_B, and quantify how far it misses Onsager\'s exact k_BT_c ≈ 2.269 J.',
              he: `לגזור את משוואת השדה הממוצע ${f('m = tanh((qJm + h)/k_BT)')} ואת ${f('T_c = qJ/k_B')} שלה, ולכמת עד כמה היא מחטיאה את התוצאה המדויקת של אונסאגר ${f('k_BT_c ≈ 2.269 J')}.`,
            },
          },
          {
            id: 'OBJ-15.1-5',
            text: {
              en: 'Estimate ⟨|m|⟩, the susceptibility and the heat capacity from Monte Carlo traces through the fluctuation identities, and locate T_c from the susceptibility peak.',
              he: `לאמוד את ${f('⟨|m|⟩')}, את הסוספטיביליות ואת קיבול החום מעקבות מונטה קרלו בעזרת זהויות הפלוקטואציה, ולאתר את ${f('T_c')} משיא הסוספטיביליות.`,
            },
          },
          {
            id: 'OBJ-15.1-6',
            text: {
              en: 'Describe hysteresis, finite-size rounding and critical slowing down as measurements, and say what finite simulations can and cannot establish about the infinite-N singularity.',
              he: 'לתאר היסטרזיס, עיגול של גודל סופי והאטה קריטית כמדידות, ולומר מה סימולציות סופיות יכולות ואינן יכולות לבסס על הסינגולריות של מערכת אינסופית.',
            },
          },
          {
            id: 'OBJ-15.1-7',
            text: {
              en: 'Attach a defensible error bar to a Monte Carlo average using the autocorrelation time, N_eff = n/(2τ), and reject conclusions that do not survive a change of seed.',
              he: `לצרף פס שגיאה שאפשר להגן עליו לממוצע מונטה קרלו בעזרת זמן המתאם העצמי, ${f('N_eff = n/(2τ)')}, ולדחות מסקנות שאינן שורדות החלפת זרע.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 16,
    part: 'advanced',
    title: { en: 'Thermal radiation and the heat capacity of solids', he: 'קרינה תרמית וקיבול החום של מוצקים' },
    lessons: [
      {
        id: '16.1',
        title: {
          en: 'Two catastrophes, one assumption: thermal radiation and solids',
          he: 'שתי קטסטרופות, הנחה אחת: קרינה תרמית ומוצקים',
        },
        objectives: [
          {
            id: 'OBJ-16.1-1',
            text: {
              en: 'Derive the mean energy of a single quantized harmonic mode, ⟨E⟩ = hν/(exp(hν/(k_B T)) − 1), from the oscillator partition function, and recover classical equipartition k_B T when hν ≪ k_B T.',
              he: `לגזור את האנרגיה הממוצעת של אופן הרמוני מקוונטט יחיד, ${f('⟨E⟩ = hν/(exp(hν/(k_B T)) − 1)')}, מפונקציית החלוקה של המתנד, ולשחזר את חלוקת האנרגיה השווה הקלאסית ${f('k_B T')} כאשר ${f('hν ≪ k_B T')}.`,
            },
          },
          {
            id: 'OBJ-16.1-2',
            text: {
              en: 'Count standing-wave modes in a cavity to obtain g(ν) dν = (8πV/c³) ν² dν, and explain why equipartition over those modes predicts infinite energy density (the ultraviolet catastrophe).',
              he: `לספור את אופני הגלים העומדים בחלל כדי לקבל ${f('g(ν) dν = (8πV/c³) ν² dν')}, ולהסביר מדוע חלוקת אנרגיה שווה על פני האופנים הללו חוזה צפיפות אנרגיה אינסופית (הקטסטרופה האולטרה-סגולה).`,
            },
          },
          {
            id: 'OBJ-16.1-3',
            text: {
              en: 'State Planck\'s law in both spectral variables, convert via the Jacobian u_λ = u_ν |dν/dλ| = u_ν c/λ², and explain why the frequency peak and wavelength peak fall at different photons.',
              he: `לנסח את חוק פלאנק בשני המשתנים הספקטרליים, לעבור ביניהם דרך היעקוביאן ${f('u_λ = u_ν |dν/dλ| = u_ν c/λ²')}, ולהסביר מדוע שיא התדירות ושיא אורך הגל נופלים על פוטונים שונים.`,
            },
          },
          {
            id: 'OBJ-16.1-4',
            text: {
              en: 'Compute both Wien peaks (ν_max = 2.821 k_B T/h, λ_max T = 2.898 × 10⁻³ m·K) and the Stefan–Boltzmann total energy density u = aT⁴ and radiated flux σT⁴, predicting how total power and spectral shape change with T.',
              he: `לחשב את שני שיאי וין (${f('ν_max = 2.821 k_B T/h')}, ${f('λ_max T = 2.898 × 10⁻³ m·K')}) ואת צפיפות האנרגיה הכוללת של סטפן–בולצמן ${f('u = aT⁴')} ושטף הקרינה ${f('σT⁴')}, ולחזות כיצד ההספק הכולל וצורת הספקטרום משתנים עם ${f('T')}.`,
            },
          },
          {
            id: 'OBJ-16.1-5',
            text: {
              en: 'State the photon-gas thermodynamics P = u/3, S/V = (4/3)aT³, n ∝ T³, and μ = 0, and give the one-line thermodynamic reason why non-conserved photons have zero chemical potential.',
              he: `לנסח את תרמודינמיקת גז הפוטונים ${f('P = u/3')}, ${f('S/V = (4/3)aT³')}, ${f('n ∝ T³')} ו-${f('μ = 0')}, ולתת את הנימוק התרמודינמי החד לכך שלפוטונים שמספרם אינו נשמר יש פוטנציאל כימי אפס.`,
            },
          },
          {
            id: 'OBJ-16.1-6',
            text: {
              en: 'Derive the Einstein heat capacity C(T) = 3Nk_B (θ_E/T)² exp(θ_E/T)/(exp(θ_E/T) − 1)² and its high-T Dulong–Petit limit 3Nk_B and low-T exponential freeze-out, distinguishing freeze-out from zero-point motion.',
              he: `לגזור את קיבול החום של איינשטיין ${f('C(T) = 3Nk_B (θ_E/T)² exp(θ_E/T)/(exp(θ_E/T) − 1)²')} ואת גבולותיו — דולונג–פטי ${f('3Nk_B')} ב-${f('T')} גבוהה וקפיאה מעריכית ב-${f('T')} נמוכה — תוך הבחנה בין קפיאה לבין תנועת נקודת האפס.`,
            },
          },
          {
            id: 'OBJ-16.1-7',
            text: {
              en: 'Explain Debye\'s phonon-spectrum correction, evaluate C(T) from the Debye integral, extract the low-temperature T³ law C = (12π⁴/5)Nk_B(T/θ_D)³, and fit θ_D to measured calorimetric data.',
              he: `להסביר את תיקון ספקטרום הפונונים של דבאי, לחשב את ${f('C(T)')} מאינטגרל דבאי, לחלץ את חוק ה-${f('T³')} בטמפרטורות נמוכות ${f('C = (12π⁴/5)Nk_B(T/θ_D)³')}, ולהתאים את ${f('θ_D')} לנתונים קלורימטריים מדודים.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 17,
    part: 'advanced',
    title: { en: 'Quantum gases', he: 'גזים קוונטיים' },
    lessons: [
      {
        id: '17.1',
        title: {
          en: 'Identical particles, opposite habits: Bose–Einstein and Fermi–Dirac gases',
          he: 'חלקיקים זהים, הרגלים הפוכים: גזי בוז–איינשטיין ופרמי–דיראק',
        },
        objectives: [
          {
            id: 'OBJ-17.1-1',
            text: {
              en: 'State the symmetry postulate — a single-particle state holds any number of identical bosons but at most one identical fermion — and count two-particle states under classical, Bose and Fermi rules (4 / 3 / 1).',
              he: `לנסח את אקסיומת הסימטריה — מצב חד-חלקיקי מכיל כל מספר של בוזונים זהים אך לכל היותר פרמיון זהה אחד — ולספור מצבי שני חלקיקים לפי הכלל הקלאסי, כלל בוז וכלל פרמי (${f('4 / 3 / 1')}).`,
            },
          },
          {
            id: 'OBJ-17.1-2',
            text: {
              en: 'Derive the mean occupations n_BE = 1/(exp((ε − μ)/(k_B T)) − 1) and n_FD = 1/(exp((ε − μ)/(k_B T)) + 1) from the grand-canonical sum over one state, and explain why a Bose gas requires μ < ε_0 while n_FD needs no such bound.',
              he: `לגזור את האכלוסים הממוצעים ${f('n_BE = 1/(exp((ε − μ)/(k_B T)) − 1)')} ו-${f('n_FD = 1/(exp((ε − μ)/(k_B T)) + 1)')} מהסכום הגרנד-קנוני על מצב אחד, ולהסביר מדוע גז בוז מחייב ${f('μ < ε_0')} בעוד ${f('n_FD')} אינו זקוק לחסם כזה.`,
            },
          },
          {
            id: 'OBJ-17.1-3',
            text: {
              en: 'Show that both quantum occupations reduce to n_MB = exp(−(ε − μ)/(k_B T)) when exp((ε − μ)/(k_B T)) ≫ 1, and apply the classical criterion n λ³ ≪ 1 with λ = h/√(2π m k_B T).',
              he: `להראות ששני האכלוסים הקוונטיים מצטמצמים אל ${f('n_MB = exp(−(ε − μ)/(k_B T))')} כאשר ${f('exp((ε − μ)/(k_B T)) ≫ 1')}, וליישם את הקריטריון הקלאסי ${f('n λ³ ≪ 1')} עם ${f('λ = h/√(2π m k_B T)')}.`,
            },
          },
          {
            id: 'OBJ-17.1-4',
            text: {
              en: 'Count standing-wave states in a 3D box to obtain g(ε) ∝ √ε, and use n λ³ = g_s F(μ/(k_B T)) to determine μ(T; N) and predict how it moves as T falls for classical, Bose and Fermi gases.',
              he: `לספור מצבי גלים עומדים בתיבה תלת-ממדית כדי לקבל ${f('g(ε) ∝ √ε')}, ולהשתמש ב-${f('n λ³ = g_s F(μ/(k_B T))')} כדי לקבוע את ${f('μ(T; N)')} ולחזות לאן הוא נע כשהטמפרטורה יורדת בגז קלאסי, בגז בוז ובגז פרמי.`,
            },
          },
          {
            id: 'OBJ-17.1-5',
            text: {
              en: 'Explain Bose–Einstein condensation as saturation of excited states below T_c = (2π ħ²/(m k_B))(n/(g_s ζ(3/2)))^(2/3), giving N_0/N = 1 − (T/T_c)^(3/2) and density-independent pressure P = ζ(5/2) g_s k_B T / λ³.',
              he: `להסביר עיבוי בוז–איינשטיין כרוויה של המצבים המעוררים מתחת ל-${f('T_c = (2π ħ²/(m k_B))(n/(g_s ζ(3/2)))^(2/3)')}, המניבה ${f('N_0/N = 1 − (T/T_c)^(3/2)')} ולחץ בלתי תלוי בצפיפות ${f('P = ζ(5/2) g_s k_B T / λ³')}.`,
            },
          },
          {
            id: 'OBJ-17.1-6',
            text: {
              en: 'Compute ε_F = (ħ²/(2m))(3π² n)^(2/3), T_F = ε_F/k_B, ground-state energy U = (3/5) N ε_F and degeneracy pressure P = (2/5) n ε_F of an ideal Fermi gas, and compare P with classical n k_B T.',
              he: `לחשב את ${f('ε_F = (ħ²/(2m))(3π² n)^(2/3)')}, את ${f('T_F = ε_F/k_B')}, את אנרגיית מצב היסוד ${f('U = (3/5) N ε_F')} ואת לחץ הניוון ${f('P = (2/5) n ε_F')} של גז פרמי אידיאלי, ולהשוות את ${f('P')} אל ${f('n k_B T')} הקלאסי.`,
            },
          },
          {
            id: 'OBJ-17.1-7',
            text: {
              en: 'Explain why a metal\'s electronic heat capacity is linear in T and tiny at room temperature (C_el = (π²/2) N k_B T/T_F from the k_B T shell at ε_F), and separate γT from βT³ in low-temperature C/T vs T² data.',
              he: `להסביר מדוע קיבול החום האלקטרוני של מתכת ליניארי ב-${f('T')} וזעיר בטמפרטורת החדר (${f('C_el = (π²/2) N k_B T/T_F')} מהקליפה בעובי ${f('k_B T')} ב-${f('ε_F')}), ולהפריד בין ${f('γT')} ל-${f('βT³')} בנתוני ${f('C/T')} מול ${f('T²')} בטמפרטורות נמוכות.`,
            },
          },
          {
            id: 'OBJ-17.1-8',
            text: {
              en: 'Reconstruct Planck\'s spectral energy density as the μ = 0 Bose–Einstein occupation times the photon mode density, and explain why non-conserved cavity photons have μ = 0 and do not condense.',
              he: `לשחזר את צפיפות האנרגיה הספקטרלית של פלאנק כמכפלת אכלוס בוז–איינשטיין ב-${f('μ = 0')} בצפיפות אופני הפוטונים, ולהסביר מדוע לפוטוני חלל שמספרם אינו נשמר יש ${f('μ = 0')} והם אינם מתעבים.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 18,
    part: 'advanced',
    title: { en: 'Fluctuations and transport', he: 'פלוקטואציות והובלה' },
    lessons: [
      {
        id: '18.1',
        title: {
          en: 'Fluctuations and transport: the noise that carries heat',
          he: 'פלוקטואציות והובלה: הרעש הנושא חום',
        },
        objectives: [
          {
            id: 'OBJ-18.1-1',
            text: {
              en: 'Use Var(E) = k_B T² C_V to measure a heat capacity from the energy fluctuations of canonical samples alone, and explain why a longer run measures the fluctuation more precisely but never makes it smaller.',
              he: `להשתמש ב-${f('Var(E) = k_B T² C_V')} כדי למדוד קיבול חום מתוך פלוקטואציות האנרגיה של דגימות קנוניות בלבד, ולהסביר מדוע הרצה ארוכה יותר מודדת את הפלוקטואציה בדיוק גבוה יותר אך לעולם אינה מקטינה אותה.`,
            },
          },
          {
            id: 'OBJ-18.1-2',
            text: {
              en: 'Show that σ_E/⟨E⟩ ~ N^(−1/2) follows from Var(E) = k_B T² C_V for any system whose U and C_V are extensive, and explain why canonical and microcanonical descriptions therefore agree for macroscopic N although the identity itself holds only when energy is free to fluctuate.',
              he: `להראות כי ${f('σ_E/⟨E⟩ ~ N^(−1/2)')} נובע מ-${f('Var(E) = k_B T² C_V')} עבור כל מערכת שבה ${f('U')} ו-${f('C_V')} אקסטנסיביים, ולהסביר מדוע התיאור הקנוני והמיקרו-קנוני מסכימים עבור ${f('N')} מאקרוסקופי אף שהזהות עצמה תקפה רק כשהאנרגיה חופשית להתנודד.`,
            },
          },
          {
            id: 'OBJ-18.1-3',
            text: {
              en: 'Derive the diffusion equation ∂P/∂t = D ∂²P/∂x² as the continuum limit of an unbiased random walk, with D = ℓ²/(2τ) in one dimension, stating the hypotheses (independent steps, finite variance) and naming what breaks under correlated steps.',
              he: `לגזור את משוואת הדיפוזיה ${f('∂P/∂t = D ∂²P/∂x²')} כגבול הרצף של הילוך אקראי בלתי מוטה, עם ${f('D = ℓ²/(2τ)')} בממד אחד, לציין את ההנחות (צעדים בלתי תלויים, שונות סופית) ולזהות מה נשבר בצעדים בעלי מתאם.`,
            },
          },
          {
            id: 'OBJ-18.1-4',
            text: {
              en: 'Use the Green’s function P(x, t) = (4π D t)^(−1/2) exp(−x²/(4 D t)) to predict ⟨x²⟩ = 2 D t and the √t advance of a diffusion front, and distinguish diffusive spreading (slope 1 on a log–log MSD plot) from ballistic spreading (slope 2).',
              he: `להשתמש בפונקציית גרין ${f('P(x, t) = (4π D t)^(−1/2) exp(−x²/(4 D t))')} כדי לחזות ${f('⟨x²⟩ = 2 D t')} ואת התקדמות חזית הדיפוזיה כמו ${f('√t')}, ולהבחין בין התפשטות דיפוזיבית (שיפוע ${f('1')} בגרף לוג–לוג של ${f('⟨x²⟩')}) לבין התפשטות בליסטית (שיפוע ${f('2')}).`,
            },
          },
          {
            id: 'OBJ-18.1-5',
            text: {
              en: 'Measure D three independent ways — the slope of the mean squared displacement, a Green’s-function fit to the histogram, and the integral of the velocity autocorrelation (Green–Kubo) — quote each as value ± error, and judge whether they are consistent.',
              he: `למדוד את ${f('D')} בשלוש דרכים בלתי תלויות — שיפוע ההעתק הריבועי הממוצע, התאמת פונקציית גרין להיסטוגרמה ואינטגרל המתאם העצמי של המהירות (גרין–קובו) — לדווח על כל אחת כערך עם פס שגיאה ולשפוט אם הן עקביות.`,
            },
          },
          {
            id: 'OBJ-18.1-6',
            text: {
              en: 'Estimate the mean free path λ = 1/(√2 n σ), the collision rate, and the transport trio D ~ (1/3) v̄ λ, η ~ (1/3) n m v̄ λ, κ ~ (1/3) n c_v v̄ λ as order-of-magnitude estimates, and explain why the viscosity of a dilute gas does not depend on its density.',
              he: `להעריך את המהלך החופשי הממוצע ${f('λ = 1/(√2 n σ)')}, את קצב ההתנגשויות ואת שלישיית ההובלה ${f('D ~ (1/3) v̄ λ')}, ${f('η ~ (1/3) n m v̄ λ')} ו-${f('κ ~ (1/3) n c_v v̄ λ')} כהערכות סדר גודל, ולהסביר מדוע צמיגותו של גז דליל אינה תלויה בצפיפותו.`,
            },
          },
          {
            id: 'OBJ-18.1-7',
            text: {
              en: 'State the local-equilibrium assumption behind every transport coefficient, and identify when it fails (temperature or flow speed changing appreciably over a mean free path, Knudsen number λ/L not small).',
              he: `לנסח את הנחת שיווי המשקל המקומי העומדת מאחורי כל מקדם הובלה, ולזהות מתי היא נכשלת (כשהטמפרטורה או מהירות הזרימה משתנות במידה ניכרת על פני מהלך חופשי ממוצע, כלומר מספר קנודסן ${f('λ/L')} אינו קטן).`,
            },
          },
          {
            id: 'OBJ-18.1-8',
            text: {
              en: 'Derive the Einstein relation D = k_B T / ζ from the balance of drift and diffusion in sedimentation equilibrium, and use it with Stokes drag ζ = 6π η a to obtain Avogadro’s number from the Brownian motion of a bead.',
              he: `לגזור את יחס איינשטיין ${f('D = k_B T / ζ')} מאיזון סחיפה ודיפוזיה בשיווי משקל שיקוע, ולהשתמש בו יחד עם גרר סטוקס ${f('ζ = 6π η a')} כדי להסיק את מספר אבוגדרו מתנועה בראונית של כדורית.`,
            },
          },
        ],
      },
    ],
  },
];

/** "4.1" → "4-1", the lesson's path segment. */
export const lessonSlug = (id: string) => id.replace('.', '-');

/** A module number as ThermoLab prints it: 4 → "04". */
export const moduleNumber = (n: number) => String(n).padStart(2, '0');

export function chapterOf(id: string): Chapter | undefined {
  const n = Number(id.split('.')[0]);
  return chapters.find((c) => c.n === n);
}

/** All planned lessons in course order. */
export const lessonOrder: PlannedLesson[] = chapters.flatMap((c) => c.lessons);

/** Every objective of the course, by id. */
export const objectiveById: Map<string, Objective & { lesson: string }> = new Map(
  lessonOrder.flatMap((l) => l.objectives.map((o) => [o.id, { ...o, lesson: l.id }] as const)),
);

/** The objectives of one chapter, in course order. */
export const chapterObjectives = (n: number): Objective[] =>
  (chapters.find((c) => c.n === n)?.lessons ?? []).flatMap((l) => l.objectives);
