/**
 * Defines the background Blackboard check as soon as the JS bundle loads (imported first by
 * index.ts). When the system wakes the app only for the check, no screen mounts, so the task must
 * already exist by then.
 */
import { defineBlackboardTask } from './background';

defineBlackboardTask();
