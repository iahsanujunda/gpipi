function normalize(value) {
  return (value ?? '').trim().toLocaleLowerCase()
}

function byName(left, right) {
  return left.exercise.name.localeCompare(right.exercise.name, undefined, { sensitivity: 'base' })
}

/**
 * Splits the catalog for one search: matches on name first, then on a confirmed alias (which
 * the row then shows), with the active program's exercises grouped ahead of the rest.
 * `exact` is true when the text already names an exercise or alias, so Create is not offered.
 */
export function searchExercises(exercises, query) {
  const text = normalize(query)
  const rows = exercises.flatMap((exercise) => {
    if (!text || normalize(exercise.name).includes(text)) return [{ exercise, alias: null }]
    const alias = (exercise.aliases ?? []).find((item) => normalize(item).includes(text))
    return alias ? [{ exercise, alias }] : []
  }).sort(byName)
  const exact = text !== '' && exercises.some((exercise) => (
    normalize(exercise.name) === text || (exercise.aliases ?? []).some((alias) => normalize(alias) === text)
  ))
  return {
    program: rows.filter((row) => row.exercise.inActiveProgram),
    others: rows.filter((row) => !row.exercise.inActiveProgram),
    exact,
  }
}
