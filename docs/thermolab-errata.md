# Errors found in ThermoLab while porting

Each line is something wrong in ThermoLab (`../thermolab`) that the port found and corrected
here. ThermoLab is fixed separately, from this list; mark a line **fixed** with the ThermoLab PR
when it is.

## Module 04: pressure

- The relative pressure fluctuation of a mole: 4·10⁻¹³ → 1.3·10⁻¹². **Fixed** (thermolab #23).
- The lesson explains a steady gauge by the N^(-1/2) spread between gases. A gauge is steady
  because it averages an astronomical number of impacts, a different count, and its jitter
  depends on temperature and mass.

## Module 15: Ising

- Hysteresis loop areas 2.20 / 1.48 / 1.18 → 1.82 / 1.33 / 1.08 (64 seeds; ThermoLab's Python
  agrees).
- Quiz Q-15-6: the variance at 2.5 J is about 0.060, not 0.0049.
- A 16×16 lattice at 2.0 J does sometimes reverse in 10⁵ sweeps (0–3 times over 8 seeds).
- τ at T_c for L = 16: 10.5 sweeps, not 9.6.
- The extrapolated T_c from the quoted peaks: 2.268, not 2.272.
- Worked example 3's sixth iterate: 0.762, not 0.763.
- The hook: bulk iron cooled in zero field breaks into domains and is not magnetized.
- Peierls: the argument, made rigorous, does prove that the square lattice orders.

## Module 00: orientation

- Independence is defined as ⟨XY⟩ = ⟨X⟩⟨Y⟩, and the covariance is said to vanish "exactly when" X and Y
  are independent, "and then — and only then —" do variances add. That is uncorrelatedness: independence
  implies it, not conversely (X uniform on {−1, 0, 1}, Y = X²: Cov = 0, yet Y is fixed by X), and variances
  add whenever the covariance vanishes. The lesson defines independence by factorized joint probabilities.
- Math refresher: "(∂U/∂T)_V and (∂U/∂T)_P … are the heat capacities at constant volume and at constant
  pressure". C_P is (∂H/∂T)_P; for a monatomic ideal gas (∂U/∂T)_P = (3/2)Nk_B = C_V, while C_P = (5/2)Nk_B.
- Conventions, epistemic labels: Stirling's relative error does not fall as ln N / N. The error is
  ½ ln(2πN), so the relative error is ln(2πN)/[2N(ln N − 1)], of order 1/N: 8.9·10⁻³ at N = 100
  (ln N / N = 4.6·10⁻²) and 6.1·10⁻⁷ at N = 10⁶ (ln N / N = 1.4·10⁻⁵). It approaches 1/(2N) only
  logarithmically slowly (1.8 times it at N = 100, 1.2 times at 10⁶).
- Hebrew conventions page: its dice model specification drops "and the deterministic chaos that is the
  actual reason a throw looks random" from *Ignored* and "beyond its distribution" from *Failure modes*;
  the English page and both module pages have them.
- Quiz Q-00-2: "if you got 17.5 you forgot to subtract the square of the mean". 17.5 is Σ(k − 3.5)², the
  squared deviations not divided by 6; forgetting to subtract μ² gives ⟨X²⟩ = 91/6 = 15.17.

## Module 01: thermal equilibrium

- The hop model's implicit conductance is κ = k_B n_A n_B / ((n_A + n_B) Q) per step, not k_B/Q (Advanced
  section, English line 427 and Hebrew line 395; `equilibrium.relaxation_time` docstring). With C = nk_B,
  Newton's τ = C_A C_B / (κ(C_A + C_B)) equals the model's τ ≈ Q only for that κ; it also follows directly from
  the mean drift, C_A ⟨ΔT_A⟩ = −(ε/Q)(q_A − pQ) = (k_B/Q) · n_A n_B/(n_A + n_B) · (T_B − T_A). For n_A = 100,
  n_B = 300, Q = 700 it is 0.107 k_B per step, against k_B/Q = 0.0014 k_B.
- Transfer section, module 12 bullet: the canonical Einstein solid does not give "the same number" as
  T = qε/(nk_B). Its partition function gives k_BT = ε/ln(1 + n/q), which approaches ε(q/n + 1/2) only at high
  temperature: 1.44 ε at one quantum per oscillator, against 1 ε; and 25.50 ε at 25 quanta per oscillator (the
  notebook's hot body), against 25 ε. The notebook's cold body holds 12.5 and reads 12.99 ε, against 12.5 ε.
  ThermoLab's own module 12 (lines 701–711) says "equipartition's reading plus half a quantum", which
  contradicts module 01's "the same number".
- Two epistemic labels are wrong (English lines 267 and 300, Hebrew 249 and 278). "The discrete simulation
  realises exactly this law" is labelled *numerical-observation*, but what it states, that the mean gap follows
  (1 − 1/Q)^n exactly, is a theorem about the model, proved in the Advanced section; and "A caution about what
  the simulation proves" is labelled *open-question*, but it states the scope of the evidence, which is not open.
  The same box says the ODE derivation "proves the law"; it derives the exponential from Newton's law, which is
  itself empirical (the page's own label).
- Line 425 says the result "becomes the continuous exponential e^{−n/τ} once Q ≫ 1, with τ = −1/ln(1 − 1/Q) → Q".
  With that τ, (1 − 1/Q)^n = e^{−n/τ} exactly for every Q ≥ 2; only τ ≈ Q − 1/2 needs Q ≫ 1. An imprecision, not
  an error; the port states it correctly.

## Module 02: equations of state

- `data/co2-isotherm-280k.csv` (and its two notebook copies) is hand-built: its own header says "Hand-constructed
  for this course … this is not a live pull from NIST" and "illustrative", and the page and notebook call it
  "representative published values". The mislabelling is in the headings and labels: "The NIST CO2 isotherm" (page
  and notebook Part 5), the legend "NIST (measured)", and the quiz Q-02-4/5 feedback ("NIST CO2 isotherm data").
  Three of its five stated NIST reference values are wrong (T_c = 304.13 K and P_c = 7.3773 MPa are right). NIST
  Chemistry WebBook (fluid.cgi, CO₂, 280 K): P_sat = 4.1607 MPa (CSV 4.1663), saturated vapour 121.74 kg/m³ (CSV
  114.8), saturated liquid 883.58 kg/m³ (CSV 827). So the plateau runs from 361.5 to 49.8 cm³/mol, not 383.4 to
  53.2. The vapour rows have round Z (0.97, 0.94, 0.90, 0.85, 0.80, 0.75, 0.71); the first two lie 0.2–0.4% below
  NIST's isotherm at the same molar volume and the other five 1.7–2.9% above (NIST: 0.45248, 0.87907, 1.71725,
  2.41651, 3.01643, 3.42834 and 3.82865 MPa at the seven volumes; for example 1.2e-3 m³/mol: 1.746 against 1.717
  MPa; 4.2e-4: 3.935 against 3.829 MPa). The row 5.0e-5 m³/mol at 6.5 MPa is inside NIST's two-phase region (880
  kg/m³ < 883.58), so it should be 4.16 MPa. The port quotes NIST's isotherm.
- Explore, alt text of `gases-surface.mp4`: the fold is "a region where the surface is no longer single-valued in
  pressure for a given volume and temperature". P(v, T) of the van der Waals equation is single-valued everywhere;
  it is v at given (P, T) that has three values below T_c.
- Model specification (page, notebook, `gases.py` docstring), *Valid when*: "moderate densities near and above T_c"
  for the van der Waals sheet. Near T_c is where it is quantitatively worst: Z_c = 3/8 against 0.275 for CO₂ (NIST
  T_c = 304.1282 K, P_c = 7.3773 MPa, ρ_c = 467.6 kg/m³) and 0.290 for argon, and its v_c = 3b is 1.37 times CO₂'s
  measured critical volume (128.5 against 94.1 cm³/mol).
- Quiz Q-02-6 calls the CO₂ constants a_m = 0.3640, b_m = 4.267e-5 "independently published … not fit from its
  critical point", and finds T_c within 0.1% "even though". Tabulated van der Waals constants are computed from the
  critical point: T_c = 304.2 K, P_c = 7.41 MPa give a_m = 0.3642, b_m = 4.267e-5 (argon's 0.1355, 3.201e-5 likewise
  come from 150.87 K, 4.898 MPa). The agreement is circular; only v_c is a test.
- Quiz Q-02-8's discussion cites "Problem 5(d) on the problem set"; problem 5 has parts (a)–(c).
- Derive: the van der Waals equation is "not a consequence of the state postulate the way the ideal gas law can be
  read as one". The state postulate says a surface exists and implies no particular equation, the ideal one
  included; the page's own box labels the ideal gas law empirical.
- Advanced: at the Boyle temperature "the two corrections cancel to leading order in 1/v at every density
  simultaneously". They cancel only in the 1/v term; for van der Waals Z = 1 + b²/v² + … there (Z = 1.005 at
  v_r = 5, T_r = 27/8). An imprecision.
- Quiz Q-02-7's correct choice: "any van der Waals substance at a given (T_r, P_r) has the same reduced volume v_r".
  Below T_c a given (T_r, P_r) on the loop's range has three v_r; the law fixes P_r from (T_r, v_r). An imprecision.
- Quiz Q-02-8's discussion: the non-monotonic region "cannot exist without both ingredients: setting either a or b to
  zero removes the critical point entirely", with a described as pulling the pressure down "at larger v". With b = 0
  and a > 0, (∂P/∂v)_T = −k_BT/v² + 2a/v³ is positive for every v < 2a/(k_BT), at every temperature (numerically,
  a = 1e-48 Pa m⁶, T = 1000 K: rising up to 1.448e-28 m³ against 2a/(k_BT) = 1.449e-28 m³): attraction alone folds
  every isotherm and the fold never closes, which is why there is no critical point (T_c = 8a/(27k_Bb) → ∞). Only
  a = 0 removes the fold. And the attraction wins at intermediate v; at large v both corrections fade, and the slope
  is the ideal −k_BT/v².
- Quiz Q-02-1's example of two independent intensive variables is "say P and T". On the condensation plateau they are
  not independent: NIST's CO₂ at 280 K and 4.1607 MPa has any molar volume from 49.8 to 361.5 cm³/mol. An
  imprecision; the port's question uses T and v.
- Problem set, problem 1(d): argon's b = 5.317e-29 m³; from b_m = 3.201e-5 m³/mol it is 5.3154e-29 (with N_A =
  6.022e23, 5.3155e-29). The "measured" T_c = 150.9 K, P_c = 4.87 MPa are not NIST's 150.687 K, 4.8630 MPa, and the
  part asks to compare all three computed critical constants with them, though T_c and P_c come back by construction
  (the constants were made from 150.87 K, 4.898 MPa); only V_c tests the model, as in Q-02-6.
- Advanced: "At low T, B(T) < 0 — attraction dominates and Z < 1; at high T, B(T) > 0 — excluded volume dominates and
  Z > 1." The sign of B fixes the sign of Z − 1 only in the dilute limit. Below T_B a van der Waals gas has Z < 1 only
  for v > b/(1 − T/T_B) and Z > 1 denser (T_r = 1.2: Z returns to 1 at v_r = 0.517). Real nitrogen at 300 K has
  B of about −4.5 cm³/mol (a fit to NIST's 0.05–1 MPa isotherm gives −4.0 to −4.6, depending on the fit) and
  Z = 1.057 at 20 MPa. An imprecision.
- Problem set, problem 5 is tagged OBJ-02-2 (the doubling test) as well as OBJ-02-4. The tag is weak rather than
  baseless (OBJ-02-2 includes forming per-particle densities, which 5(a)'s per-molecule b loosely touches), but no
  part asks to classify a quantity as extensive or intensive. The port's version (workbook W-2.1-07) adds one, on b
  and Nb.

## Module 03: probability and emergence

- Verify, "What the collapse measures" (English line 392, Hebrew 361): the distances at n = 256, heavy-tailed 0.004,
  uniform 0.012, coin 0.029, are one seed's (seed 17 of `test_standardized_sums_converge_onto_one_gaussian` gives
  0.0043, 0.0121, 0.0292). Over 8 seeds of 20,000 sums: heavy-tailed 0.0061 ± 0.0006, uniform 0.0060 ± 0.0006, coin
  0.0285 ± 0.0007, against a Gaussian floor of 0.0061 (0.87/√N; 256 seeds give 0.00606 ± 0.00011, a scatter of 0.0018
  per seed, so an 8-seed mean is good to about 0.0006). The uniform steps' 0.012 is a fluctuation to twice the floor
  and contradicts the box's own "two distributions have reached the sampling floor"; the 0.004 is below it by chance.
- Derive, the de Moivre–Laplace box (English line 288, Hebrew 266): "the terms discarded are of relative size
  1/√n" holds only for p ≠ 1/2. For the fair coin, the page's only case, the cubic term vanishes by symmetry and the
  error is of order 1/n: 1/(4n) at the peak, the page's own 0.25% at n = 100, where 1/√n would be 10%. From the
  exact pmf, the largest gap within 3σ falls as n^(−1.48) at p = 1/2 and n^(−1.01) at p = 0.2 (n = 25 to 1600). For
  p ≠ 1/2 the error at k = np itself is also of order 1/n, because the cubic term vanishes there; the n^(−1/2) lives
  across the central region, not at the peak.
- Epistemic labels (English lines 411, 429, 458; Hebrew 378, 396, 424). "What simulation can and cannot settle here"
  is labelled *open-question*, but it states the scope of numerical evidence, which is not open (as in module 01).
  "Independence is a hypothesis, not a decoration" is labelled *model-assumption*, but what it states is a numerical
  observation (the distance stalls) and a theorem about the persistent walk (the factor (1 + q)/(1 − q)).
  "Why 'Gaussian' turns up everywhere" is labelled *definition*; it defines nothing. It is the central limit
  theorem's consequence, and its "regardless of what the contributions look like" needs the theorem's hypotheses
  (independent contributions of finite variance, none dominant). One more box belongs on the list: "The walk is not
  pulled back" (English line 229, Hebrew 209), labelled *model-assumption*. Besides the assumption, it states a
  theorem (the expected displacement μ₁ × 500) and the compensation sentence of the Q-03-2 and Q-03-7 item below.
- Transfer (English line 449, Hebrew 414): "a drop of ink takes minutes to cross a centimetre and years to cross a
  metre". By diffusion, a small dye molecule in water (D ≈ 4·10⁻¹⁰ m²/s) spreads 1 cm in L²/(2D) ≈ 1.3·10⁵ s, a day
  and a half, and 1 m in about 40 years. The ratio 10⁴ is right; minutes is what convection takes. Qualify it as the
  RMS distance along one axis: the RMS distance in three dimensions reaches 1 cm in L²/(6D) = 0.48 days.
- Transfer (English line 455, Hebrew 421): a poll of 1000 has a margin near 3% "because 1/√1000 ≈ 0.032". The
  standard error of a proportion near 1/2 is √(0.25/1000) = 0.016; the 3% is the 95% margin, 1.96 × 0.016 = 0.031,
  and matches 1/√1000 only because 1.96 × 0.5 ≈ 1 (exactly, P(|k − 500| ≤ 31) = 0.954). On a page that separates
  deviation from error, an imprecision worth fixing.
- The puzzle (English line 41–43, Hebrew 41): ten thousand walkers' histogram is "the same to a precision you can set
  your watch by … reproducible to three figures". Its width at t = 1000 scatters by 0.6% from seed to seed (31.67,
  scatter 0.19, 8 seeds; 1/√(2N) = 0.7% expected): two figures. Three (a scatter of half a unit in the third figure,
  0.05 on 31.6) need N = 1/(2(0.05/31.6)²) = 2 × 10⁵ walkers, not a million; a million gives a scatter of 0.022.
- Quiz Q-03-2 (feedback on "About −30", English line 37) and Q-03-7 (feedback on "Growing", line 160): the ensemble
  mean stays at zero "because walkers who stray right are matched by walkers who stray left". That is the compensation
  across walkers that Q-03-9's last distractor rejects ("no walker can compensate for another"). The same sentence is
  in ThermoLab's lesson itself, in the "The walk is not pulled back" box: English lines 233–234 ("walkers who wander
  right are matched by walkers who wander left"), and the Hebrew box at about line 209. The mean is zero
  because each walker's expected displacement is μ₁t = 0; a finite cloud's mean is not matched to zero but scatters by
  σ₁√(t/N) (0.57 measured against 0.60 predicted for 2500 walkers at t = 900, 64 seeds).
- Quiz Q-03-5 (English lines 103–120): "stays far too wide at every n" and "the true variance is t(1+q)/(1−q) = 19t"
  are long-time statements. At n = 1 the persistent walk is the coin (variance 1), and at q = 0.9 the exact Var(x_n)/n
  is 1.9 at n = 2, 9.8 at n = 16 and 18.3 at n = 256 (from Var = t(1+q)/(1−q) − 2q(1−q^t)/(1−q)², checked against the
  direct sum of covariances). "Too wide, and stays too wide as n grows" is what holds; the distance from the Gaussian
  stalls at 0.35 (n = 16) and 0.31 (n = 256), 8 seeds of 20,000 sums. "Collapse perfectly", for the sums standardised
  by the true variance, overstates a distance that falls with n (the module's own repair numbers). The Advanced
  section, "The persistent walk recovers… the repair is exact" (English lines 529–538), has the same slip: it
  standardises with the long-time variance t(1 + q)/(1 − q), which at q = 0.9 leaves D = 0.18 at n = 16 (0.13 with the
  exact 9.8n) and 0.033 at n = 64. "Exact" and "collapse … after all" need "at long times".
- Quiz Q-03-9: the question asks where a "smooth, reproducible" histogram comes from, and the correct choice gives only
  the shape (more step sequences end near the middle, and only for coin steps). The reproducibility is the other half:
  each bar is the mean of N independent yes-or-no draws and scatters by √(f(1 − f)/N) (relative scatter 1.85%
  measured against 2.0% predicted for f = 0.1977 (exactly), N = 10,000, 64 runs). The port's correct choice names both.
- Problem set, problem 6(a) (English line 117, Hebrew 114): "show that ⟨r_t²⟩ = 2σ₁²t", under the page's own preamble
  that steps have mean μ₁, holds only for μ₁ = 0. With x and y steps of mean μ₁ each, ⟨r_t²⟩ = 2σ₁²t + 2μ₁²t²; for
  the biased step (μ₁ = 0.2, σ₁² = 0.96) at t = 1000 that is 1920 + 80,000. The spread about the mean, which
  `walker_spread` measures in (b), is what equals 2σ₁²t; state μ₁ = 0, or ask for ⟨|r_t − ⟨r_t⟩|²⟩. The same claim is in
  ThermoLab's Advanced section, "Walks in two dimensions" (English lines 518–526: "Every result above applies… =
  2σ₁²t"), under the page's general μ₁.
- `thermolab.sampling.walker_histogram` docstring: it says that with `span`, "walkers outside the span are dropped, so
  the displayed area is then the retained fraction rather than exactly 1". `np.histogram(…, range=…, density=True)`
  normalises to the retained counts, so the area is exactly 1 (checked: 1.0 with 20% of the points outside). The
  docstring is wrong; the port's is right.
- Quiz Q-03-3, feedback: "the number of heads in 100 flips sits at 50 ± 5 about 68% of the time". For the binomial,
  P(45 ≤ k ≤ 55) = 0.729 and P(46 ≤ k ≤ 54) = 0.632; the 68% is the continuous Gaussian's. The port dropped the clause;
  ThermoLab should qualify it.
- The puzzle (English line 52): "The width … is module 0's law of large numbers, read in the other direction." The
  √t width is the additivity of variances (module 0's N^(−1/2) law), not the law of large numbers. An imprecision; the
  port says "lesson 0.1's law".

## Module 05: work and thermodynamic paths

- Transfer (English line 280, Hebrew line 264): magnetic work is written as $-\mathbf{B}\cdot d\mathbf{m}$ under the
  course's $dU = \delta Q + \delta W_{\mathrm{on}}$ convention. Work done ON a magnetic sample when increasing its
  magnetic moment $\mathbf{m}$ in an applied field $\mathbf{B}$ is $+\mathbf{B}\cdot d\mathbf{m}$ (the minus sign belongs
  to the work-done-by convention, or to $-\mathbf{m}\cdot d\mathbf{B}$ when the interaction energy $-\mathbf{m}\cdot\mathbf{B}$
  is included in the energy). On a Curie paramagnet magnetized isothermally ($\Delta U = 0$, $\Delta S < 0$, so $Q < 0$),
  the first law forces $W_{\mathrm{on}} = -Q > 0$, confirming $+\mathbf{B}\cdot d\mathbf{m}$.
- Quiz Q-05-4 feedback (English line 115, Hebrew line 112): "volume is conserved but perfectly exact". Volume is not
  conserved in a cylinder with a moving piston (nor in general); it is *not* conserved yet $dV$ is exact, which is the
  intended proof that exactness has nothing to do with conservation.
- Problem set, Problem 4 (English lines 68–78, Hebrew lines 65–74): compresses a gas from $(V_1, P_1)$ to an unspecified
  $V_2$ under constant $P_{\mathrm{ext}} = 3P_1$ and asks to compare with a quasistatic adiabat to the same $V_2$,
  without stating that the compression is thermally insulated ($Q = 0$) and without constraining $V_2$. For a thermally
  insulated monatomic gas ($\gamma = 5/3$), mechanical equilibrium stops at $V_2 = \tfrac35 V_1 = 0.6 V_1$ ($W_{\mathrm{on}} =
  1.20\,P_1 V_1$ against the adiabat's $0.609\,P_1 V_1$); for $V_2 < 0.254\,V_1$, $3P_1(V_1 - V_2)$ actually falls below
  the quasistatic adiabatic work because $3P_1$ cannot compress an insulated gas that far.
- Advanced, "Irreversible work, properly" (English lines 357–358, Hebrew lines 335–337): "an irreversible round trip
  always leaves the gas with more energy than it started with." A round trip that returns the gas to its starting *state*
  (e.g. isothermally) has $\Delta U = 0$ and dumps the extra work as heat into the surroundings; it leaves the gas with
  more internal energy specifically on a thermally insulated ($Q = 0$) round trip in volume back to $V_1$ (ending at a
  hotter, different state). An imprecision; the port distinguishes the two.
- Derive, epistemic label (English line 229, Hebrew line 217): "What is a theorem here and what is an assumption" is
  labelled *approximation*, although it contrasts a definition ($W_{\mathrm{on}} = -\int P\,dV$) with an ideal-gas model
  assumption ($U = U(T)$ alone).
- Verify, check 1 (English lines 241–243, Hebrew lines 229–231): quotes relative error below $10^{-6}$ for the isotherm
  and adiabat without naming the grid resolution. At `paths.py`'s default `n_points = 257`, the relative errors are
  $1.38 \times 10^{-6}$ and $3.22 \times 10^{-6}$; `work_along`'s default `n_points = 513` gives $3.44 \times 10^{-7}$
  and $8.04 \times 10^{-7}$, and `test_limits.py` uses `n_points = 4097` ($5.37 \times 10^{-9}$ and $1.26 \times 10^{-8}$).
  An imprecision.
- Quiz Q-05-7 feedback (English line 188, Hebrew line 181): "The net work around a loop is minus the enclosed area"
  omits the orientation (minus clockwise, plus counter-clockwise), and line 193 drops the minus sign ("equals the
  enclosed area"); Q-05-5 (`05-work-paths.en.yml` line 126) is tagged `reversible-just-backward` although the question
  tests whether a slammed piston's work equals the area under a $P$–$V$ curve rather than reversibility.
- Transfer, Engines (English lines 282–283, Hebrew lines 266–267): writes "$\oint dU = 0$ and the net work equals the
  net heat." Under ThermoLab's own $dU = \delta Q + \delta W_{\mathrm{on}}$ convention, $W_{\mathrm{on}}^{\mathrm{net}} =
  -Q^{\mathrm{net}}$ (minus the net heat); this is a leak from the work-done-by convention.
- Quiz Q-05-8 discussion (English lines 239–240, Hebrew lines 228–229): attributes wrong predictions to "picturing the
  isotherm's larger temperature-related heat flow", whereas the isobaric expansion absorbs $Q = \tfrac52 P_1 V$ ($3.6\times$
  more heat than the isotherm's $0.693\,P_1 V$; even the isobar+isochore two-leg route absorbs $P_1 V > 0.693\,P_1 V$).
- Derive & Quiz (English line 188, Hebrew 178; Q-05-2 line 52; Q-05-8 line 236): quotes "about 45% more" work for the
  two-leg route against the isotherm; $1/\ln 2 - 1 = 44.27\%$ rounds to $44\%$, not $45\%$ (from dividing by rounded $0.69$).
- Quiz Q-05-3 (English line 69, Hebrew line 66): asks about isothermal expansion of "a gas" without specifying "ideal",
  then asserts $\Delta U = 0$ and cites "For an ideal gas" in feedback (line 91).
- Transfer, epistemic label (English lines 287–288, Hebrew lines 270–271): "Reversible does not simply mean 'can run
  backwards'" is labelled *model-assumption*, although it states the *definition* of reversibility.
- `thermolab.paths.Path.is_closed` and `join` (`src/thermolab/paths.py` lines 140–141, 197–198): use `np.isclose` with
  default `atol = 1e-8`, so at module 05's own microscopic scale ($N = 1000$, $P \approx 4.14 \times 10^{-15}\,\text{Pa}$),
  `is_closed` returns `True` for open isochores and `join` silently accepts disconnected paths.

## Module 06: thermodynamic processes

- Derive, "Why 'expanding gases cool' is true and irrelevant here" (English line 301): calls the slight residual cooling
  of a real gas in a free expansion ($U = \text{const}$) "the Joule–Thomson effect". Constant-energy free-expansion
  cooling is the **Joule effect**, governed by the Joule coefficient $(\partial T/\partial V)_U$ (which the lesson's own
  Advanced section names correctly at line 518); the Joule–Thomson effect is constant-enthalpy ($H = U + PV$) throttling
  through a porous plug (which Transfer line 430 states correctly).
- Advanced, "Where the missing work went" (English line 514): writes "All three have the same $\Delta U$; they have
  different $\Delta S$". This directly contradicts the table and the preceding sentence on the same page: the three
  adiabatic expansions to $2V_1$ have $\Delta U = W_{\mathrm{on}} = -0.555$, $-0.375$, and $0\,P_1 V_1$ respectively.
  All three share $Q = 0$ and the final volume $2V_1$, not $\Delta U$ (and they also have different $\Delta S$, with only
  the quasistatic adiabat at $\Delta S = 0$).
- Verify #4 staircase (`tests/test_convergence.py` line 346, lesson English line 371): dividing the expansion into $n$
  steps that each expand against $P_{\mathrm{ext}} = P_{\mathrm{start}}$ (the pressure at the *start* of each step) is
  an explicit-Euler discretisation: at $n = 1$ it gives $T_2 = 100\,\text{K}$ and extracts $P_1 V_1$ of work, colder
  than the reversible adiabat ($189.0\,\text{K}$, $0.555\,P_1 V_1$), which is mechanically unachievable by spontaneous
  expansion against a constant load and violates the second law for adiabatic expansion. Genuine spontaneous constant-load
  steps using `external_pressure_for_equilibrium_at` start at $T_2 = 225.0\,\text{K}$ ($n = 1$), reach $192.2\,\text{K}$
  ($n = 16$) and $189.2\,\text{K}$ ($n = 256$, $0.11\%$ above $189.0\,\text{K}$), and converge to $189.0\,\text{K}$ from
  *above* as $O(1/n)$ (fitted order $0.99$).
- Verify #6, epistemic label (English line 405): "What the simulation has and has not established" is labelled
  *open-question*, though it states the scope of numerical evidence rather than an unresolved question (same pattern as
  modules 01 and 03).
- Transfer, diesel engine (English line 425): says adiabatic compression of air ($\gamma = 1.4$) by a factor of $20$
  raises its temperature "past 700 K". Starting from $300\,\text{K}$, $T_2 = 300 \times 20^{0.4} = 994\,\text{K} \approx
  721\,^\circ\text{C}$; "past 700 K" is true as a lower bound, but appears to mix up $721\,^\circ\text{C}$ and kelvins.
  An imprecision; the port quotes $994\,\text{K}$ ($721\,^\circ\text{C}$).
- `thermolab.processes.external_pressure_for_equilibrium_at` (`src/thermolab/processes.py` line 465): computes the
  denominator as `volume_ratio * c_p - n_particles * K_B`, which suffers floating-point cancellation at the exact
  single-step compression asymptote $r = 2/(f + 2) = 0.4$ for $f = 3$ (evaluating to $+1.78 \times 10^{-15}\,\text{J/K}$
  at $N = N_A$ ($1\,\text{mol}$) and $+3.01 \times 10^{-36}\,\text{J/K}$ at $N = 1000$ — still $> 0$, triggering the bug
  and returning an unphysical huge pressure rather than raising `ValueError`). Writing the dimensionless denominator
  `volume_ratio * (f + 2) - 2` evaluates to `0.0` identically across $f = 3, 5, 6, 7$ and raises cleanly.

## Module 07: the second law and heat engines

- `CycleResult.__post_init__` (`src/thermolab/engines.py` line 203): checks loop closure only on `internal_energy`
  ($|U_{\mathrm{end}} - U_{\mathrm{start}}| \le 10^{-9}|U_{\mathrm{start}}|$), so an open isothermal sequence
  (same $T$, different $V$) silently passes closure. The port checks both `internalEnergy` and `volume` (plus
  intermediate stroke junctions).
- Verify, check 5 epistemic label (`content/en/thermodynamics/07-second-law.md` line 1026): "What a numerical sweep
  can and cannot establish" is labelled *open-question*, though it states the scope of numerical falsification versus
  mathematical proof, which is not an open question (same pattern as modules 01 and 03).
- Worked example 4, cooling cup of coffee (`content/en/thermodynamics/07-second-law.md` lines 1258, 1265): for
  $C = 1046\,\text{J/K}$ cooling from $353\,\text{K}$ to $293\,\text{K}$, $293 C \ln(353/293) = 57\,095.46\,\text{J}$
  (not $57\,096\,\text{J}$) and $S_{\mathrm{gen}} = 19.3329\,\text{J/K}$, giving
  $W_{\max} = T_{\mathrm{room}} S_{\mathrm{gen}} = 5664.54\,\text{J}$ (which rounds to $5665\,\text{J}$, not
  $5664\,\text{J}$; a minor intermediate-rounding slip).

## Module 08: multiplicity

- Verify, check 3 (English lines 313–314, Hebrew lines 308–309): claims that at $N = 4000$ the Gaussian approximation
  to $\Omega(N, n)/2^N$ agrees with the exact combinatorial value to better than $1\%$ across $n \in [1700, 2300]$.
  Because $\sigma = \sqrt{4000}/2 \approx 31.62$, $n = 1700$ lies $9.49\sigma$ from the peak, where the quartic term
  $-4(n - N/2)^4/(3N^3) \approx -0.169$ makes the Gaussian overestimate the exact probability by $17.2\%$
  ($3.611 \times 10^{-22}$ vs. $3.080 \times 10^{-22}$). Pointwise relative error stays under $1\%$ only inside
  $|n - 2000| \le 158$ (within $\pm 5.0\sigma$, e.g. $0.78\%$ at $n = 1850$); across $[1700, 2300]$ it is the error
  *relative to the peak height* that stays below $10^{-4}$ ($6.25 \times 10^{-5}$).
- Derive, Counting the multiplicity (English lines 184–185, Hebrew lines 178–179): describes $n = 0$ as "(every object
  in the first state)", contradicting the definition of $n$ as the number of objects in the first state (line 143).
  $n = 0$ has zero objects in the first state (every object in the second state); $n = N$ has every object in the first.
- Explain it in your own words, item 3 (English lines 398–399, Hebrew lines 386–387): asks students to justify the
  answer "using the additivity of $\Omega$ for independent subsystems." Multiplicity is *multiplicative*
  ($\Omega_{AB} = \Omega_A \Omega_B$); it is the entropy $S = k_B \ln \Omega$ that is additive.
- Advanced, Full Stirling series (English line 435, Hebrew line 426): writes "The series does not converge as
  $N \to \infty$ for fixed number of terms." That reverses the definition of an asymptotic series: for a *fixed*
  number of terms $K$, the error vanishes as $N \to \infty$; the series diverges when taking $K \to \infty$ at *fixed* $N$.
- Derive, Extensivity numerical observation (English line 298, Hebrew line 294): cites $\tfrac{1}{2}\ln(\pi N)$ as the
  correction in $S(2N, N) - 2S(N, N/2)$, omitting $-\ln 2$: $\ln\Omega(2N, N) - 2\ln\Omega(N, N/2) =
  \tfrac{1}{2}\ln(\pi N / 4) + O(1/N)$ ($2.530$ exact at $N = 200$, vs. $\tfrac{1}{2}\ln(200\pi/4) = 2.528$ and
  $\tfrac{1}{2}\ln(200\pi) = 3.222$). An imprecision; the port quotes the exact $\tfrac{1}{2}\ln(\pi N / 4)$.
- Verify, epistemic label (English line 337, Hebrew line 331): "A caution about what the simulation proves" is
  labelled `open-question`, though it states the scope of simulation evidence rather than an open physics question
  (same mislabelling as in modules 01 and 03).
