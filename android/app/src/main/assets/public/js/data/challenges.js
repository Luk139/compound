/**
 * challenges.js
 * ------------------------------------------------------------------
 * Built-in challenges (Challenges screen). Each one is a normal share
 * package (same shape as an exported workout/plan/program, plus
 * habits) that gets added through mergeImportPackage(), so starting
 * a challenge never changes or removes anything already there.
 * The ids inside each package are placeholders; the import remaps
 * them to fresh ids. `pin` says which plan/program becomes current.
 *
 * GENERATED FILE, identical copy in website/js/challenges.js - edit
 * both together.
 * ------------------------------------------------------------------
 */

export const CHALLENGES = [
  {
    "id": "sung-jin-woo",
    "name": "Sung Jin Woo Daily Quest",
    "tagline": "100 push-ups, 100 sit-ups, 100 squats, 10 km run. Every day.",
    "length": "Every day, no end date",
    "color": "plum",
    "rules": [
      "100 push-ups",
      "100 sit-ups",
      "100 squats",
      "10 km run",
      "Every single day. Split the reps however you like."
    ],
    "note": "Same routine as Saitama's workout from One Punch Man.",
    "pin": {
      "type": "plan",
      "id": "sjw-plan"
    },
    "package": {
      "shareType": "challenge",
      "exercises": {
        "ex-pushups": {
          "id": "ex-pushups",
          "name": "Push-ups"
        },
        "ex-situps": {
          "id": "ex-situps",
          "name": "Sit-ups"
        },
        "ex-bwsquats": {
          "id": "ex-bwsquats",
          "name": "Bodyweight Squats"
        }
      },
      "workouts": {
        "sjw-w": {
          "id": "sjw-w",
          "name": "Daily Quest",
          "color": "plum",
          "exerciseIds": [
            "ex-pushups",
            "ex-situps",
            "ex-bwsquats"
          ],
          "targets": {
            "ex-pushups": {
              "sets": 5,
              "repsMin": 20,
              "repsMax": 20
            },
            "ex-situps": {
              "sets": 5,
              "repsMin": 20,
              "repsMax": 20
            },
            "ex-bwsquats": {
              "sets": 5,
              "repsMin": 20,
              "repsMax": 20
            }
          }
        }
      },
      "runTemplates": {
        "sjw-run": {
          "id": "sjw-run",
          "name": "Daily Quest Run",
          "color": "teal",
          "goal": "10 km"
        }
      },
      "plans": {
        "sjw-plan": {
          "id": "sjw-plan",
          "name": "Daily Quest",
          "goal": "Every day: 100 push-ups, 100 sit-ups, 100 squats, 10 km run.",
          "daily": true,
          "workoutIds": [
            "sjw-w"
          ],
          "runTemplateIds": [
            "sjw-run"
          ],
          "itemOrder": [
            {
              "type": "workout",
              "id": "sjw-w"
            },
            {
              "type": "run",
              "id": "sjw-run"
            }
          ]
        }
      },
      "habits": {
        "sjw-h1": {
          "id": "sjw-h1",
          "name": "100 Push-ups",
          "intervalDays": null
        },
        "sjw-h2": {
          "id": "sjw-h2",
          "name": "100 Sit-ups",
          "intervalDays": null
        },
        "sjw-h3": {
          "id": "sjw-h3",
          "name": "100 Squats",
          "intervalDays": null
        },
        "sjw-h4": {
          "id": "sjw-h4",
          "name": "10 km Run",
          "intervalDays": null
        }
      }
    }
  },
  {
    "id": "sung-jin-woo-lite",
    "name": "Sung Jin Woo Lite",
    "tagline": "Beginner version. Starts at 20 each + 1 km, levels up weekly.",
    "length": "8 weeks",
    "color": "plum",
    "rules": [
      "Week 1: 20 push-ups, sit-ups, squats + 1 km",
      "Every week a bit more",
      "Week 8: 100 each + 5 km",
      "Every day. Today always shows this week's quest."
    ],
    "note": "After week 8 you're ready for the full Daily Quest.",
    "pin": {
      "type": "program",
      "id": "lite-prog"
    },
    "package": {
      "shareType": "challenge",
      "exercises": {
        "ex-pushups": {
          "id": "ex-pushups",
          "name": "Push-ups"
        },
        "ex-situps": {
          "id": "ex-situps",
          "name": "Sit-ups"
        },
        "ex-bwsquats": {
          "id": "ex-bwsquats",
          "name": "Bodyweight Squats"
        }
      },
      "workouts": {
        "lite-w1": {
          "id": "lite-w1",
          "name": "Daily Quest Lite W1",
          "color": "plum",
          "exerciseIds": [
            "ex-pushups",
            "ex-situps",
            "ex-bwsquats"
          ],
          "targets": {
            "ex-pushups": {
              "sets": 2,
              "repsMin": 10,
              "repsMax": 10
            },
            "ex-situps": {
              "sets": 2,
              "repsMin": 10,
              "repsMax": 10
            },
            "ex-bwsquats": {
              "sets": 2,
              "repsMin": 10,
              "repsMax": 10
            }
          }
        },
        "lite-w2": {
          "id": "lite-w2",
          "name": "Daily Quest Lite W2",
          "color": "plum",
          "exerciseIds": [
            "ex-pushups",
            "ex-situps",
            "ex-bwsquats"
          ],
          "targets": {
            "ex-pushups": {
              "sets": 3,
              "repsMin": 10,
              "repsMax": 10
            },
            "ex-situps": {
              "sets": 3,
              "repsMin": 10,
              "repsMax": 10
            },
            "ex-bwsquats": {
              "sets": 3,
              "repsMin": 10,
              "repsMax": 10
            }
          }
        },
        "lite-w3": {
          "id": "lite-w3",
          "name": "Daily Quest Lite W3",
          "color": "plum",
          "exerciseIds": [
            "ex-pushups",
            "ex-situps",
            "ex-bwsquats"
          ],
          "targets": {
            "ex-pushups": {
              "sets": 4,
              "repsMin": 10,
              "repsMax": 10
            },
            "ex-situps": {
              "sets": 4,
              "repsMin": 10,
              "repsMax": 10
            },
            "ex-bwsquats": {
              "sets": 4,
              "repsMin": 10,
              "repsMax": 10
            }
          }
        },
        "lite-w4": {
          "id": "lite-w4",
          "name": "Daily Quest Lite W4",
          "color": "plum",
          "exerciseIds": [
            "ex-pushups",
            "ex-situps",
            "ex-bwsquats"
          ],
          "targets": {
            "ex-pushups": {
              "sets": 5,
              "repsMin": 10,
              "repsMax": 10
            },
            "ex-situps": {
              "sets": 5,
              "repsMin": 10,
              "repsMax": 10
            },
            "ex-bwsquats": {
              "sets": 5,
              "repsMin": 10,
              "repsMax": 10
            }
          }
        },
        "lite-w5": {
          "id": "lite-w5",
          "name": "Daily Quest Lite W5",
          "color": "plum",
          "exerciseIds": [
            "ex-pushups",
            "ex-situps",
            "ex-bwsquats"
          ],
          "targets": {
            "ex-pushups": {
              "sets": 4,
              "repsMin": 15,
              "repsMax": 15
            },
            "ex-situps": {
              "sets": 4,
              "repsMin": 15,
              "repsMax": 15
            },
            "ex-bwsquats": {
              "sets": 4,
              "repsMin": 15,
              "repsMax": 15
            }
          }
        },
        "lite-w6": {
          "id": "lite-w6",
          "name": "Daily Quest Lite W6",
          "color": "plum",
          "exerciseIds": [
            "ex-pushups",
            "ex-situps",
            "ex-bwsquats"
          ],
          "targets": {
            "ex-pushups": {
              "sets": 5,
              "repsMin": 14,
              "repsMax": 14
            },
            "ex-situps": {
              "sets": 5,
              "repsMin": 14,
              "repsMax": 14
            },
            "ex-bwsquats": {
              "sets": 5,
              "repsMin": 14,
              "repsMax": 14
            }
          }
        },
        "lite-w7": {
          "id": "lite-w7",
          "name": "Daily Quest Lite W7",
          "color": "plum",
          "exerciseIds": [
            "ex-pushups",
            "ex-situps",
            "ex-bwsquats"
          ],
          "targets": {
            "ex-pushups": {
              "sets": 5,
              "repsMin": 17,
              "repsMax": 17
            },
            "ex-situps": {
              "sets": 5,
              "repsMin": 17,
              "repsMax": 17
            },
            "ex-bwsquats": {
              "sets": 5,
              "repsMin": 17,
              "repsMax": 17
            }
          }
        },
        "lite-w8": {
          "id": "lite-w8",
          "name": "Daily Quest Lite W8",
          "color": "plum",
          "exerciseIds": [
            "ex-pushups",
            "ex-situps",
            "ex-bwsquats"
          ],
          "targets": {
            "ex-pushups": {
              "sets": 5,
              "repsMin": 20,
              "repsMax": 20
            },
            "ex-situps": {
              "sets": 5,
              "repsMin": 20,
              "repsMax": 20
            },
            "ex-bwsquats": {
              "sets": 5,
              "repsMin": 20,
              "repsMax": 20
            }
          }
        }
      },
      "runTemplates": {
        "lite-r1": {
          "id": "lite-r1",
          "name": "Quest Run 1 km",
          "color": "teal",
          "goal": "1 km"
        },
        "lite-r2": {
          "id": "lite-r2",
          "name": "Quest Run 1.5 km",
          "color": "teal",
          "goal": "1.5 km"
        },
        "lite-r3": {
          "id": "lite-r3",
          "name": "Quest Run 2 km",
          "color": "teal",
          "goal": "2 km"
        },
        "lite-r4": {
          "id": "lite-r4",
          "name": "Quest Run 2.5 km",
          "color": "teal",
          "goal": "2.5 km"
        },
        "lite-r5": {
          "id": "lite-r5",
          "name": "Quest Run 3 km",
          "color": "teal",
          "goal": "3 km"
        },
        "lite-r6": {
          "id": "lite-r6",
          "name": "Quest Run 3.5 km",
          "color": "teal",
          "goal": "3.5 km"
        },
        "lite-r7": {
          "id": "lite-r7",
          "name": "Quest Run 4 km",
          "color": "teal",
          "goal": "4 km"
        },
        "lite-r8": {
          "id": "lite-r8",
          "name": "Quest Run 5 km",
          "color": "teal",
          "goal": "5 km"
        }
      },
      "plans": {
        "lite-p1": {
          "id": "lite-p1",
          "name": "Daily Quest Lite W1",
          "goal": "Every day: 20 push-ups, 20 sit-ups, 20 squats, 1 km run.",
          "daily": true,
          "workoutIds": [
            "lite-w1"
          ],
          "runTemplateIds": [
            "lite-r1"
          ],
          "itemOrder": [
            {
              "type": "workout",
              "id": "lite-w1"
            },
            {
              "type": "run",
              "id": "lite-r1"
            }
          ]
        },
        "lite-p2": {
          "id": "lite-p2",
          "name": "Daily Quest Lite W2",
          "goal": "Every day: 30 push-ups, 30 sit-ups, 30 squats, 1.5 km run.",
          "daily": true,
          "workoutIds": [
            "lite-w2"
          ],
          "runTemplateIds": [
            "lite-r2"
          ],
          "itemOrder": [
            {
              "type": "workout",
              "id": "lite-w2"
            },
            {
              "type": "run",
              "id": "lite-r2"
            }
          ]
        },
        "lite-p3": {
          "id": "lite-p3",
          "name": "Daily Quest Lite W3",
          "goal": "Every day: 40 push-ups, 40 sit-ups, 40 squats, 2 km run.",
          "daily": true,
          "workoutIds": [
            "lite-w3"
          ],
          "runTemplateIds": [
            "lite-r3"
          ],
          "itemOrder": [
            {
              "type": "workout",
              "id": "lite-w3"
            },
            {
              "type": "run",
              "id": "lite-r3"
            }
          ]
        },
        "lite-p4": {
          "id": "lite-p4",
          "name": "Daily Quest Lite W4",
          "goal": "Every day: 50 push-ups, 50 sit-ups, 50 squats, 2.5 km run.",
          "daily": true,
          "workoutIds": [
            "lite-w4"
          ],
          "runTemplateIds": [
            "lite-r4"
          ],
          "itemOrder": [
            {
              "type": "workout",
              "id": "lite-w4"
            },
            {
              "type": "run",
              "id": "lite-r4"
            }
          ]
        },
        "lite-p5": {
          "id": "lite-p5",
          "name": "Daily Quest Lite W5",
          "goal": "Every day: 60 push-ups, 60 sit-ups, 60 squats, 3 km run.",
          "daily": true,
          "workoutIds": [
            "lite-w5"
          ],
          "runTemplateIds": [
            "lite-r5"
          ],
          "itemOrder": [
            {
              "type": "workout",
              "id": "lite-w5"
            },
            {
              "type": "run",
              "id": "lite-r5"
            }
          ]
        },
        "lite-p6": {
          "id": "lite-p6",
          "name": "Daily Quest Lite W6",
          "goal": "Every day: 70 push-ups, 70 sit-ups, 70 squats, 3.5 km run.",
          "daily": true,
          "workoutIds": [
            "lite-w6"
          ],
          "runTemplateIds": [
            "lite-r6"
          ],
          "itemOrder": [
            {
              "type": "workout",
              "id": "lite-w6"
            },
            {
              "type": "run",
              "id": "lite-r6"
            }
          ]
        },
        "lite-p7": {
          "id": "lite-p7",
          "name": "Daily Quest Lite W7",
          "goal": "Every day: 85 push-ups, 85 sit-ups, 85 squats, 4 km run.",
          "daily": true,
          "workoutIds": [
            "lite-w7"
          ],
          "runTemplateIds": [
            "lite-r7"
          ],
          "itemOrder": [
            {
              "type": "workout",
              "id": "lite-w7"
            },
            {
              "type": "run",
              "id": "lite-r7"
            }
          ]
        },
        "lite-p8": {
          "id": "lite-p8",
          "name": "Daily Quest Lite W8",
          "goal": "Every day: 100 push-ups, 100 sit-ups, 100 squats, 5 km run.",
          "daily": true,
          "workoutIds": [
            "lite-w8"
          ],
          "runTemplateIds": [
            "lite-r8"
          ],
          "itemOrder": [
            {
              "type": "workout",
              "id": "lite-w8"
            },
            {
              "type": "run",
              "id": "lite-r8"
            }
          ]
        }
      },
      "programs": {
        "lite-prog": {
          "id": "lite-prog",
          "name": "Sung Jin Woo Lite",
          "goal": "Level up to 100/100/100 + 5 km",
          "weeks": [
            {
              "id": "lite-wk1",
              "label": "Week 1",
              "planId": "lite-p1",
              "note": "20 each + 1 km"
            },
            {
              "id": "lite-wk2",
              "label": "Week 2",
              "planId": "lite-p2",
              "note": "30 each + 1.5 km"
            },
            {
              "id": "lite-wk3",
              "label": "Week 3",
              "planId": "lite-p3",
              "note": "40 each + 2 km"
            },
            {
              "id": "lite-wk4",
              "label": "Week 4",
              "planId": "lite-p4",
              "note": "50 each + 2.5 km"
            },
            {
              "id": "lite-wk5",
              "label": "Week 5",
              "planId": "lite-p5",
              "note": "60 each + 3 km"
            },
            {
              "id": "lite-wk6",
              "label": "Week 6",
              "planId": "lite-p6",
              "note": "70 each + 3.5 km"
            },
            {
              "id": "lite-wk7",
              "label": "Week 7",
              "planId": "lite-p7",
              "note": "85 each + 4 km"
            },
            {
              "id": "lite-wk8",
              "label": "Week 8",
              "planId": "lite-p8",
              "note": "100 each + 5 km"
            }
          ]
        }
      },
      "habits": {
        "lite-h1": {
          "id": "lite-h1",
          "name": "Daily Quest",
          "intervalDays": null
        }
      }
    }
  },
  {
    "id": "75-hard",
    "name": "75 Hard",
    "tagline": "75 days, 6 daily rules, no days off.",
    "length": "75 days",
    "color": "rust",
    "rules": [
      "Two 45-minute workouts, one of them outdoors",
      "Follow a diet, no cheat meals, no alcohol",
      "Drink 3.8 L (1 gallon) of water",
      "Read 10 pages of a non-fiction book",
      "Take a progress photo",
      "Miss anything and you restart at day 1"
    ],
    "note": "Adds the six rules as daily habits. \"Workout 1\" ticks itself when you log any workout or run.",
    "pin": null,
    "package": {
      "shareType": "challenge",
      "habits": {
        "h75-1": {
          "id": "h75-1",
          "name": "Workout 1 (45 min)",
          "intervalDays": null,
          "autoTrack": {
            "source": "workout"
          }
        },
        "h75-2": {
          "id": "h75-2",
          "name": "Outdoor workout (45 min)",
          "intervalDays": null
        },
        "h75-3": {
          "id": "h75-3",
          "name": "Diet, no alcohol",
          "intervalDays": null
        },
        "h75-4": {
          "id": "h75-4",
          "name": "3.8 L water",
          "intervalDays": null
        },
        "h75-5": {
          "id": "h75-5",
          "name": "Read 10 pages",
          "intervalDays": null
        },
        "h75-6": {
          "id": "h75-6",
          "name": "Progress photo",
          "intervalDays": null
        }
      }
    }
  },
  {
    "id": "built-like-toji",
    "name": "Built Like Toji",
    "tagline": "3-day Push / Pull / Legs for a lean, athletic build.",
    "length": "12 weeks",
    "color": "rust",
    "rules": [
      "Push, Pull, Legs, then repeat",
      "Hard sets close to failure",
      "Add weight or reps every week"
    ],
    "note": "Based on the HashFit \"Built Like Toji\" program.",
    "pin": {
      "type": "plan",
      "id": "d7d40914-a617-4334-9c8b-13c873ab0881"
    },
    "package": {
      "shareType": "challenge",
      "exercises": {
        "72e2973f-e4c8-4657-bec6-c436088e86c5": {
          "id": "72e2973f-e4c8-4657-bec6-c436088e86c5",
          "name": "Incline Dumbbell Press"
        },
        "fcdeedc9-46df-48d3-ae0b-79edfeb608ab": {
          "id": "fcdeedc9-46df-48d3-ae0b-79edfeb608ab",
          "name": "Chest Dip"
        },
        "a3bc736d-1e9d-451e-8b66-6f0e2a6b474a": {
          "id": "a3bc736d-1e9d-451e-8b66-6f0e2a6b474a",
          "name": "Tricep Pushdown"
        },
        "32ce0cc4-fbe0-4db3-b547-0168b8dcc1d6": {
          "id": "32ce0cc4-fbe0-4db3-b547-0168b8dcc1d6",
          "name": "Lateral Raise"
        },
        "ae7e097d-c789-4695-ae7a-8b33c60dc508": {
          "id": "ae7e097d-c789-4695-ae7a-8b33c60dc508",
          "name": "Neck Curl"
        },
        "77395989-f6ce-4ba8-8e87-9b3fb0000727": {
          "id": "77395989-f6ce-4ba8-8e87-9b3fb0000727",
          "name": "Flat Leg Raise"
        },
        "c4ad4609-6560-421f-bb2c-ad67a03f5e13": {
          "id": "c4ad4609-6560-421f-bb2c-ad67a03f5e13",
          "name": "Pull Up"
        },
        "7e701a13-1f43-413b-8704-8c9dd85db3e0": {
          "id": "7e701a13-1f43-413b-8704-8c9dd85db3e0",
          "name": "Barbell Row"
        },
        "ecf41cc0-28e6-4bab-9829-6841361f5d54": {
          "id": "ecf41cc0-28e6-4bab-9829-6841361f5d54",
          "name": "Shrugs"
        },
        "ea530808-57c0-434d-98d1-f4bc6f6d0ed3": {
          "id": "ea530808-57c0-434d-98d1-f4bc6f6d0ed3",
          "name": "Bicep Curl"
        },
        "2414565b-bd9b-441e-a993-f815be5418a7": {
          "id": "2414565b-bd9b-441e-a993-f815be5418a7",
          "name": "Face Pull"
        },
        "c403830f-ea25-4345-96e1-b6f5d663ac1a": {
          "id": "c403830f-ea25-4345-96e1-b6f5d663ac1a",
          "name": "Leg Press"
        },
        "eb412964-b12b-4d6d-94d4-439367d27e75": {
          "id": "eb412964-b12b-4d6d-94d4-439367d27e75",
          "name": "Romanian Deadlift"
        },
        "750f267a-fcb8-433a-9a4a-e70beca783dd": {
          "id": "750f267a-fcb8-433a-9a4a-e70beca783dd",
          "name": "Leg Extension"
        },
        "32495c50-829d-410d-809e-3c49c93c2a08": {
          "id": "32495c50-829d-410d-809e-3c49c93c2a08",
          "name": "Leg Curl"
        }
      },
      "workouts": {
        "192cf668-7b28-44e3-b9fc-1beb9b381f1f": {
          "id": "192cf668-7b28-44e3-b9fc-1beb9b381f1f",
          "name": "Push (Built Like Toji)",
          "color": "rust",
          "exerciseIds": [
            "72e2973f-e4c8-4657-bec6-c436088e86c5",
            "fcdeedc9-46df-48d3-ae0b-79edfeb608ab",
            "a3bc736d-1e9d-451e-8b66-6f0e2a6b474a",
            "32ce0cc4-fbe0-4db3-b547-0168b8dcc1d6",
            "ae7e097d-c789-4695-ae7a-8b33c60dc508",
            "77395989-f6ce-4ba8-8e87-9b3fb0000727"
          ],
          "targets": {
            "72e2973f-e4c8-4657-bec6-c436088e86c5": {
              "sets": 3,
              "repsMin": 6,
              "repsMax": 10
            },
            "fcdeedc9-46df-48d3-ae0b-79edfeb608ab": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            },
            "a3bc736d-1e9d-451e-8b66-6f0e2a6b474a": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            },
            "32ce0cc4-fbe0-4db3-b547-0168b8dcc1d6": {
              "sets": 4,
              "repsMin": 8,
              "repsMax": 12
            },
            "ae7e097d-c789-4695-ae7a-8b33c60dc508": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            },
            "77395989-f6ce-4ba8-8e87-9b3fb0000727": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            }
          }
        },
        "6501c326-8e38-4d8c-afc9-f878c85f0760": {
          "id": "6501c326-8e38-4d8c-afc9-f878c85f0760",
          "name": "Pull (Built Like Toji)",
          "color": "blue",
          "exerciseIds": [
            "c4ad4609-6560-421f-bb2c-ad67a03f5e13",
            "7e701a13-1f43-413b-8704-8c9dd85db3e0",
            "ecf41cc0-28e6-4bab-9829-6841361f5d54",
            "ea530808-57c0-434d-98d1-f4bc6f6d0ed3",
            "2414565b-bd9b-441e-a993-f815be5418a7",
            "77395989-f6ce-4ba8-8e87-9b3fb0000727"
          ],
          "targets": {
            "c4ad4609-6560-421f-bb2c-ad67a03f5e13": {
              "sets": 3,
              "repsMin": 5,
              "repsMax": 10
            },
            "7e701a13-1f43-413b-8704-8c9dd85db3e0": {
              "sets": 3,
              "repsMin": 6,
              "repsMax": 10
            },
            "ecf41cc0-28e6-4bab-9829-6841361f5d54": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            },
            "ea530808-57c0-434d-98d1-f4bc6f6d0ed3": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            },
            "2414565b-bd9b-441e-a993-f815be5418a7": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            },
            "77395989-f6ce-4ba8-8e87-9b3fb0000727": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            }
          }
        },
        "96ab4cce-5361-4842-9a8f-09b09b73692f": {
          "id": "96ab4cce-5361-4842-9a8f-09b09b73692f",
          "name": "Legs (Built Like Toji)",
          "color": "gold",
          "exerciseIds": [
            "c403830f-ea25-4345-96e1-b6f5d663ac1a",
            "eb412964-b12b-4d6d-94d4-439367d27e75",
            "750f267a-fcb8-433a-9a4a-e70beca783dd",
            "32495c50-829d-410d-809e-3c49c93c2a08",
            "ae7e097d-c789-4695-ae7a-8b33c60dc508",
            "77395989-f6ce-4ba8-8e87-9b3fb0000727"
          ],
          "targets": {
            "c403830f-ea25-4345-96e1-b6f5d663ac1a": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            },
            "eb412964-b12b-4d6d-94d4-439367d27e75": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            },
            "750f267a-fcb8-433a-9a4a-e70beca783dd": {
              "sets": 2,
              "repsMin": 8,
              "repsMax": 12
            },
            "32495c50-829d-410d-809e-3c49c93c2a08": {
              "sets": 2,
              "repsMin": 8,
              "repsMax": 12
            },
            "ae7e097d-c789-4695-ae7a-8b33c60dc508": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            },
            "77395989-f6ce-4ba8-8e87-9b3fb0000727": {
              "sets": 3,
              "repsMin": 8,
              "repsMax": 12
            }
          }
        }
      },
      "runTemplates": {},
      "plans": {
        "d7d40914-a617-4334-9c8b-13c873ab0881": {
          "id": "d7d40914-a617-4334-9c8b-13c873ab0881",
          "name": "Built Like Toji (3-Tage-Split)",
          "goal": "3x/Woche, beliebige Tage mit Ruhetag dazwischen (z.B. Mo/Mi/Fr). Reihenfolge Push->Pull->Legs, 12 Wochen unveraendert durchziehen, Fortschritt nur ueber Gewicht/Wiederholungen (Double Progression). Bei den grossen Grundlagen 1 Wiederholung Reserve lassen, bei Lateral Raise/Neck Curl/Leg Raise den letzten Satz bis zum Muskelversagen.",
          "workoutIds": [
            "192cf668-7b28-44e3-b9fc-1beb9b381f1f",
            "6501c326-8e38-4d8c-afc9-f878c85f0760",
            "96ab4cce-5361-4842-9a8f-09b09b73692f"
          ],
          "runTemplateIds": [],
          "itemOrder": [
            {
              "type": "workout",
              "id": "192cf668-7b28-44e3-b9fc-1beb9b381f1f"
            },
            {
              "type": "workout",
              "id": "6501c326-8e38-4d8c-afc9-f878c85f0760"
            },
            {
              "type": "workout",
              "id": "96ab4cce-5361-4842-9a8f-09b09b73692f"
            }
          ]
        }
      }
    }
  }
];

export function getChallenge(id) {
  return CHALLENGES.find(c => c.id === id) || null;
}

/** Short summary of what starting a challenge adds, e.g. ["4 habits", "1 workout", "1 plan"]. */
export function challengeContents(ch) {
  const n = k => Object.keys(ch.package[k] || {}).length;
  const pl = (c, w) => `${c} ${w}${c === 1 ? '' : 's'}`;
  const out = [];
  if (n('habits')) out.push(pl(n('habits'), 'habit'));
  if (n('workouts')) out.push(pl(n('workouts'), 'workout'));
  if (n('runTemplates')) out.push(pl(n('runTemplates'), 'run'));
  if (n('programs')) out.push(pl(n('programs'), 'program'));
  else if (n('plans')) out.push(pl(n('plans'), 'plan'));
  return out;
}
