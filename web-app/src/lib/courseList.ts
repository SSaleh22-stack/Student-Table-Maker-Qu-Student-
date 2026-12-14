/** The offered courses list (App.tsx): which entries were added by hand, and how courses are matched. */
import type { Course } from '../types';

/** Courses added by hand sit at the end of the list: their __originalIndex starts here */
export const MANUAL_FROM = 999999;

export const isManualCourse = (c: Course): boolean => ((c as Course & { __originalIndex?: number }).__originalIndex ?? 0) >= MANUAL_FROM;

/** A course code without spaces, any case ("CS 211" and "cs211" are one course) */
export const codeKey = (code: string): string => code.replace(/\s+/g, '').toUpperCase();
