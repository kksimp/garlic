// Locals in a function: a counting loop with arithmetic and compares.
function run() {
  let sum = 0;
  for (let i = 0; i < 300000; i++) {
    sum = (sum + i * 3) % 1000003;
    if (sum > 500000) sum -= 7;
  }
  return sum;
}
console.log(run());
