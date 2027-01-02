#!/usr/bin/env bash
# A z3 that fails at chosen sampling scripts, for tests/prove/conform_test.ts:
# at each named in $VECTOR_FAIL ("once" asks about every branch, "literals"
# evaluates the model, "alone" asks about one branch) it runs out of memory,
# and at the one $VECTOR_REJECT names it rejects a line and answers all the same.
# With "corner" in $VECTOR_FAIL, "once" leaves only its last query, a corner, undecided,
# and with "literal", "literals" leaves only its first, a corner too.
# Every other script goes to the real z3 ($VECTOR_REAL_Z3), but a sampling script with
# no cap on its memory is an error.
script=$(cat)
step=other
if [[ $script == *"(set-option :timeout 2500)"* ]]; then
  case $script in
    *"(define-fun branch0 "*) step=literals ;;
    *"(push 1)"*) step=once ;;
    *) step=alone ;;
  esac
  if [[ $script != "(set-option :memory_max_size 1500)"* ]]; then
    echo "(error \"the $step script has no cap on its memory\")"
    exit 1
  fi
fi
if [[ " $VECTOR_FAIL " == *" $step "* ]]; then
  echo '(error "out of memory")'
  exit 101
fi
if [[ $VECTOR_REJECT == "$step" ]]; then
  echo '(error "line 1 column 1: rejected")'
fi
undecided=
if [[ $step == once && " $VECTOR_FAIL " == *" corner "* ]]; then
  undecided=$(grep -o '@@Q[0-9]*' <<<"$script" | tail -n 1)
elif [[ $step == literals && " $VECTOR_FAIL " == *" literal "* ]]; then
  undecided=@@Q0
fi
if [[ -n $undecided ]]; then
  printf '%s\n' "$script" | "$VECTOR_REAL_Z3" "$@" | sed "/^$undecided\$/{n;s/.*/unknown/}"
  exit "${PIPESTATUS[1]}"
fi
printf '%s\n' "$script" | "$VECTOR_REAL_Z3" "$@"
