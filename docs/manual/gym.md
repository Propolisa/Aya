---
id: gym
title: Gym
summary: Test scenarios played on Characters, judged by the quality checks, and compared side by side.
order: 6
ui:
  - GYM_MT*
  - GYM_PT*
operators:
  - gym.run
  - gym.watch
  - gym.watch_suite
---

# Gym

A Gym is a set of scenarios: a level and what the player does in it, such as running at a ledge or turning at speed.
Each scenario is played on a Character and judged by the quality checks: feet sliding, the body passing into
geometry, moves that never happen.

## Run and compare

Run plays every scenario on the Characters you choose and keeps the results. Two runs side by side show which is better
on each scenario, so a change to a Character can be tried and judged.

## Watch

Play > Scenarios in the 3D Viewport watches a scenario played live, at normal speed, with its problems marked on the
Timeline.
