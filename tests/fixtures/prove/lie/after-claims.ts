import { after, Step } from "./effects"

export const isMoved = (step: Step): boolean => step === Step.Last || after(step) !== step
