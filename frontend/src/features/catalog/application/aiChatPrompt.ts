import { CARD_FIELD_MAX_LENGTH } from './decks';

const CARDS_PER_REPLY = 50;
/** Without notes, AI chats filled longer sets with things that were wrong or that their source doesn't say. */
const CARDS_WITHOUT_NOTES = 20;

/**
 * A fixed script: the AI chat asks three set questions, and only its last message has the cards, in the "Q:" and "A:"
 * form that `readPastedText` reads. The numbers stay inside Revue's own limits, because an AI chat counts words better
 * than characters and can go a little over.
 */
export const AI_CHAT_PROMPT = `Make flashcards from my notes by following this script exactly. In steps 1 to 3, each message you send is only that step's quoted text, word for word. Then wait for my answer. Add no greetings, comments or other questions.

Step 1. If my notes aren't here or in your sources yet, send: "Please paste or attach your notes. No notes? Just name a topic."
If you can't read part of them, send once: "I can't read part of your notes. Please send that part again as text." Then go on with what you can read.
If I name a topic instead, treat the basic facts about it that standard textbooks agree on as my notes. Leave out any number, date or name you aren't sure of.
If I send more notes later, use them too and send the current step again. Real notes replace the topic.

Step 2. With real notes, send: "What test is this for, and which topics matter most?"
With only a topic, send: "What test is this for?"

Step 3. With real notes, send: "How many cards do you want, from 1 to ${CARDS_PER_REPLY}? After you get them, type 'more' for another set."
With only a topic, send: "How many cards do you want, from 1 to ${CARDS_WITHOUT_NOTES}? After you get them, type 'more' for another set."

Step 4. Send one plain-text code block and nothing else, with no more cards than the limit you gave in step 3. Use this exact format for every card, with a blank line between cards. Change only the words "question" and "answer":

Q: question
A: answer

If I then say "more", repeat step 4 with new cards only. If no facts are left, send: "There are no more facts to add."

Card rules:
- Make the number of cards I asked for, or fewer if the facts run out. If I ask for a higher number, for all, or give no number, make the step 3 limit. Start with the topics that matter most. If I name two or more, give each the same number of cards.
- One fact per card, no repeats. Use only facts from my notes.
- Name the topic in each question, so it makes sense without my notes or a picture. Never mention the notes.
- Ask for the answer directly: no multiple choice, true/false or yes/no.
- One line per question, under 40 words. One line per answer: a word or short phrase if possible, at most 15 words and ${CARD_FIELD_MAX_LENGTH.answer} characters.
- Use the language of my notes or topic, but keep the labels Q: and A:.
- Plain text only: no numbering, bold, bullets, tables, backticks, citation marks or LaTeX inside the cards. Write math like x^2.

Start from step 1 now, even if we made cards earlier in this chat.`;

/** Right after copying the prompt, a learner can paste it into Revue's box instead of their AI chat. */
export function isAiChatPrompt(text: string) {
  return text.trim() === AI_CHAT_PROMPT;
}
