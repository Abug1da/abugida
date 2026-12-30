"use client";

import { useState, useEffect } from "react";
import "./typing-word.css";

const words = ["ሰላም", "ፍቅር", "ተስፋ", "ደስታ", "አቡጊዳ"];

export default function TypingWord() {
  const [wordIndex, setWordIndex] = useState(0);
  const [letterIndex, setLetterIndex] = useState(0);
  const [isDeleting, setIsDeleting] = useState(false);

  const currentWord = words[wordIndex] ?? "";
  useEffect(() => {
    const finished = !isDeleting && letterIndex === currentWord.length;
    const betweenWords = isDeleting && letterIndex === 0;
    const delay = betweenWords ? 1000 : finished ? 2000 : 250;

    const timer = setTimeout(() => {
      if (finished) {
        setIsDeleting(true);
      } else if (betweenWords) {
        setIsDeleting(false);
        setWordIndex((prev) => (prev + 1) % words.length);
        setLetterIndex(1);
      } else {
        setLetterIndex((prev) => prev + (isDeleting ? -1 : 1));
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [letterIndex, isDeleting, currentWord]);

  return <span className="typing-word">{currentWord.slice(0, letterIndex)}</span>;
}
