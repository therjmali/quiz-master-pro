/**
 * One ready-to-paste example for every kind of question. These are the formats the importer accepts; a unit
 * test parses every one of them, so the guide can never drift away from the parser.
 */
import type { QuestionKind } from '../types/quiz';

export interface TypeExample { title: string; how: string; text: string }

export const TYPE_EXAMPLES: Record<QuestionKind, TypeExample> = {
  single: {
    title: 'Single correct answer', how: 'One right option. This is the classic format and it needs no Type line.',
    text: `Q1(E). Which vitamin is essential for blood clotting?

(a) Vitamin A

(b) Vitamin C

(c) Vitamin K

(d) Vitamin D

Answer - (c) Vitamin K

Rationale -
📖 - Vitamin K is required for the synthesis of clotting factors II, VII, IX and X.`,
  },
  multiple: {
    title: 'Multiple correct answers', how: 'Tick every right option. Write all the letters in the answer. Part marks are optional (Settings).',
    text: `Q2(M). Which of the following are fat-soluble vitamins?

(a) Vitamin A

(b) Vitamin B

(c) Vitamin D

(d) Vitamin E

Type - MULTIPLE_CORRECT

Answer - (a), (c), (d)

Rationale -
📖 - Vitamins A, D, E and K are fat-soluble vitamins.`,
  },
  true_false: {
    title: 'True / False', how: 'Exactly two options: True and False.',
    text: `Q3(E). Insulin is secreted by beta cells of the pancreas.

Type - TRUE_FALSE

(a) True

(b) False

Answer - (a) True

Rationale -
📖 - Beta cells of the islets of Langerhans secrete insulin.`,
  },
  assertion_reason: {
    title: 'Assertion & Reason', how: 'An Assertion line and a Reason line, then the four standard combinations.',
    text: `Q4(H).

Assertion (A): Insulin lowers blood glucose levels.

Reason (R): Insulin promotes glucose uptake by body cells.

Type - ASSERTION_REASON

(a) Both A and R are true, and R correctly explains A.

(b) Both A and R are true, but R does not correctly explain A.

(c) A is true, but R is false.

(d) A is false, but R is true.

Answer - (a)

Rationale -
📖 - Insulin promotes glucose uptake and storage, thereby reducing blood glucose levels.`,
  },
  statement: {
    title: 'Statement based', how: 'Numbered statements (1. 2. 3. …); the options say which ones are right.',
    text: `Q5(M). Consider the following statements about hypertension:

1. Hypertension increases cardiovascular risk.

2. Hypertension always produces symptoms.

3. Regular BP monitoring is important.

Type - STATEMENT_BASED

(a) 1 and 2 only

(b) 1 and 3 only

(c) 2 and 3 only

(d) 1, 2 and 3

Answer - (b)

Rationale -
📖 - Statements 1 and 3 are correct. Hypertension is often asymptomatic.`,
  },
  match: {
    title: 'Match the following', how: 'Column A is numbered 1. 2. 3.; Column B is lettered A. B. C.; each option is a set of pairs.',
    text: `Q6(M). Match the following diseases with their causative organisms.

Type - MATCH_FOLLOWING

Column A:

1. Tuberculosis

2. Typhoid

3. Cholera

4. Tetanus

Column B:

A. Vibrio cholerae

B. Mycobacterium tuberculosis

C. Clostridium tetani

D. Salmonella Typhi

(a) 1-B, 2-D, 3-A, 4-C

(b) 1-A, 2-B, 3-C, 4-D

(c) 1-D, 2-C, 3-B, 4-A

(d) 1-C, 2-A, 3-D, 4-B

Answer - (a)

Rationale -
📖 - Each disease is associated with its corresponding causative organism.`,
  },
  sequence: {
    title: 'Sequence / arrange in order', how: 'Numbered items; each option is an order of those numbers.',
    text: `Q7(M). Arrange the steps of the nursing process in the correct sequence.

Type - SEQUENCE

1. Planning

2. Assessment

3. Evaluation

4. Implementation

5. Nursing Diagnosis

(a) 2, 5, 1, 4, 3

(b) 5, 2, 4, 1, 3

(c) 1, 2, 5, 3, 4

(d) 2, 1, 5, 3, 4

Answer - (a)

Rationale -
📖 - The nursing process follows Assessment → Diagnosis → Planning → Implementation → Evaluation.`,
  },
  case: {
    title: 'Case based', how: 'A CASE header with the scenario once, then its questions. Close it with END CASE.',
    text: `CASE 1 - Clinical Scenario

A 65-year-old patient is admitted with severe breathlessness, pedal edema and fatigue. The patient has a history of hypertension.

Q8(M). Which condition is most likely?

(a) Heart failure

(b) Appendicitis

(c) Gastritis

(d) Migraine

Answer - (a) Heart failure

Rationale -
📖 - Breathlessness and pedal edema are common manifestations of heart failure.

Q9(M). Which parameter should the nurse monitor closely?

(a) Oxygen saturation

(b) Hair growth

(c) Visual acuity

(d) Hearing ability

Answer - (a) Oxygen saturation

Rationale -
📖 - Oxygen saturation helps assess the patient's oxygenation status.

END CASE`,
  },
  image: {
    title: 'Image based', how: 'Write Image - [IMAGE_001], then attach that picture in the Create screen (or give a web address).',
    text: `Q10(M). Identify the anatomical structure shown in the image.

Type - IMAGE_BASED

Image - [IMAGE_001]

(a) Femur

(b) Humerus

(c) Tibia

(d) Fibula

Answer - (b) Humerus

Rationale -
📖 - The humerus is the long bone of the upper arm.`,
  },
  fill_blank: {
    title: 'Fill in the blank', how: 'Put _____ where the word or value is missing.',
    text: `Q11(E). The normal adult resting heart rate is _____ beats/minute.

Type - FILL_BLANK_MCQ

(a) 20–40

(b) 40–60

(c) 60–100

(d) 100–140

Answer - (c) 60–100

Rationale -
📖 - The commonly accepted normal resting adult heart rate is 60–100 beats/minute.`,
  },
  negative: {
    title: 'NOT / EXCEPT / INCORRECT', how: 'The negative word is highlighted for the student.',
    text: `Q12(H). Which of the following is NOT a symptom of hypoglycemia?

Type - NEGATIVE_MCQ

(a) Sweating

(b) Trembling

(c) Confusion

(d) Increased blood glucose

Answer - (d) Increased blood glucose

Rationale -
📖 - Hypoglycemia means low blood glucose; increased blood glucose is not a manifestation.`,
  },
  numerical: {
    title: 'Numerical (calculation)', how: 'Every option is a value, so each one needs a number.',
    text: `Q13(M). A patient receives 500 mg of a medicine in 250 mL of fluid. What is the concentration?

Type - NUMERICAL_MCQ

(a) 0.5 mg/mL

(b) 1 mg/mL

(c) 2 mg/mL

(d) 5 mg/mL

Answer - (c) 2 mg/mL

Rationale -
📖 - Concentration = Dose / Volume = 500 / 250 = 2 mg/mL.`,
  },
  clinical: {
    title: 'Clinical priority', how: 'A patient situation; words like FIRST and PRIORITY are highlighted.',
    text: `Q14(H). A patient develops sudden respiratory distress following surgery. What should the nurse do FIRST?

Type - CLINICAL_PRIORITY

(a) Document the incident

(b) Assess airway and breathing

(c) Give oral fluids

(d) Encourage ambulation

Answer - (b) Assess airway and breathing

Rationale -
📖 - Airway and breathing are immediate priorities in an acute respiratory emergency.`,
  },
  matrix: {
    title: 'Two-column matrix', how: 'Written exactly like Match the following (Column A / Column B and pair options).',
    text: `Q15(M). Match each drug with its main action.

Type - MATRIX

Column A:

1. Furosemide

2. Salbutamol

3. Heparin

Column B:

A. Anticoagulant

B. Diuretic

C. Bronchodilator

(a) 1-B, 2-C, 3-A

(b) 1-A, 2-B, 3-C

(c) 1-C, 2-A, 3-B

(d) 1-B, 2-A, 3-C

Answer - (a)

Rationale -
📖 - Furosemide is a diuretic, salbutamol a bronchodilator and heparin an anticoagulant.`,
  },
  emq: {
    title: 'Extended matching', how: 'An EMQ header with one list of options shared by several short questions. Close it with END EMQ.',
    text: `EMQ 1 - Causes of chest pain

(a) Angina pectoris

(b) Myocardial infarction

(c) Pulmonary embolism

(d) Pneumothorax

(e) Gastro-oesophageal reflux

Q16(M). A 55-year-old man has crushing central chest pain with sweating, not relieved by rest.

Answer - (b)

Rationale -
📖 - Prolonged crushing pain with autonomic features suggests myocardial infarction.

Q17(M). A young tall thin man has sudden one-sided pleuritic pain and breathlessness.

Answer - (d)

Rationale -
📖 - Sudden unilateral pleuritic pain in a tall thin young man suggests pneumothorax.

END EMQ`,
  },
};

/** Everything the "Copy prompt" button for ALL question types hands to an AI helper. */
export const COPY_PROMPT_ALL_TYPES = `You write exam questions in a fixed text format. Use exactly these formats. Every question has: a question line, the options, an Answer line and an explanation.

GENERAL RULES
1. Question line: Q + number + difficulty in brackets (E, M or H) + a full stop. Example: Q12(M). Question text
2. Options are written (a), (b), (c), (d) in lowercase, one per line (True/False has two; multiple-answer may have up to six).
3. Answer line: Answer - (b) full option text. For several correct answers: Answer - (a), (c), (d)
4. Explanation: the line "Rationale -" followed by one or more lines that start with "📖 - ".
5. Optional line "Type - NAME" tells the app what the question is. Types: SINGLE_CORRECT, MULTIPLE_CORRECT, TRUE_FALSE, ASSERTION_REASON, STATEMENT_BASED, MATCH_FOLLOWING, SEQUENCE, CASE_BASED, IMAGE_BASED, FILL_BLANK_MCQ, NEGATIVE_MCQ, NUMERICAL_MCQ, CLINICAL_PRIORITY, MATRIX, EXTENDED_MATCHING.
6. Leave one blank line between every block. Plain text only: no bold, asterisks, tables or code blocks. Give only the questions.

FORMAT PER TYPE
${(Object.keys(TYPE_EXAMPLES) as QuestionKind[]).map(k => `--- ${TYPE_EXAMPLES[k].title} ---\n${TYPE_EXAMPLES[k].how}\n\n${TYPE_EXAMPLES[k].text}`).join('\n\n')}`;

/** Dedicated Text-Only prompt (excludes image/SVG/HTML visual tags). */
export const COPY_PROMPT_TEXT_ONLY = `You write high-yield exam MCQs in a strict TEXT-ONLY offline-ready format (no [IMG:], no SVG, no HTML blocks).

GENERAL RULES
1. Question line: Q + number + difficulty in brackets (E, M or H) + full stop. Example: Q12(M). Question text
2. Options: lowercase (a), (b), (c), (d) one per line (True/False uses 2; multiple-answer up to 6).
3. Answer line: Answer - (b) full option text. Multiple-correct: Answer - (a), (c), (d)
4. Explanation: "Rationale -" followed by 1 or 2 "📖 - ..." points.
5. Optional "Type - NAME" line (e.g., SINGLE_CORRECT, MULTIPLE_CORRECT, TRUE_FALSE, ASSERTION_REASON, STATEMENT_BASED, MATCH_FOLLOWING, SEQUENCE, CASE_BASED, FILL_BLANK_MCQ, NEGATIVE_MCQ, NUMERICAL_MCQ, CLINICAL_PRIORITY, MATRIX, EXTENDED_MATCHING).
6. Plain text ONLY: do NOT include image URLs, SVG code, HTML snippets, markdown bold, tables, or commentary.

FORMAT EXAMPLES (TEXT ONLY)
${(Object.keys(TYPE_EXAMPLES) as QuestionKind[]).filter(k => k !== 'image').map(k => `--- ${TYPE_EXAMPLES[k].title} ---\n${TYPE_EXAMPLES[k].how}\n\n${TYPE_EXAMPLES[k].text}`).join('\n\n')}`;

/** Dedicated Image & Visual MCQ prompt (inline SVG diagrams, HTML clinical panels, URLs, & textbook image tags). */
export const COPY_PROMPT_IMAGE_ONLY = `You write VISUAL / IMAGE-BASED exam MCQs in the exact format supported by RJ QUIZ PRO's Visual Engine. Every question MUST include a visual element (an inline SVG schematic, an HTML clinical/lab panel, an external image link, visual options, or a textbook image placeholder).

VISUAL FORMAT OPTIONS
1. Inline SVG diagram (best for anatomy, ECG/waveforms, flowcharts, schematics):
\`\`\`svg
<svg viewBox="0 0 240 140" xmlns="http://www.w3.org/2000/svg">...</svg>
\`\`\`
2. HTML Visual Panel (best for ABG reports, lab tables, ECG telemetry strips, medication charts — pure HTML + inline CSS, NO script tags):
\`\`\`html-visual
<div style="font-family:Arial;padding:14px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a;">...</div>
\`\`\`
3. Direct Image URL or Textbook Placeholder (when real photographs/radiographs are needed):
[IMG: https://example.com/diagram.png]   OR   [IMG_NEEDED: #1 - Clear description of diagram]
4. Image-based options (place visuals cleanly inside options):
(a) Supine [IMG: https://...]
(b) Lateral [IMG: https://...]
Answer - (a)

QUESTION RULES
1. Start every question with Q1(E/M/H). Question text
2. Add "Type - IMAGE_BASED" (or CLINICAL_PRIORITY / CASE_BASED alongside a visual!)
3. Options (a), (b), (c), (d), Answer line "Answer - (letter) text", and "Rationale -" with "📖 - ..." lines (you may attach SVG/HTML/image visuals in rationales too).
4. Return ONLY the formatted MCQs — no commentary.`;

export const COPY_PROMPT_BOTH = COPY_PROMPT_ALL_TYPES;
