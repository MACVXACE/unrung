# Why eight checks are enough

This note proves the statement the project rests on, describes the counting algorithm, and explains exactly how the count of 501,783,677 differs from Richard Smith's 541,822,598.

The algebra is standard. Ringers have long described a course as a group acting on part of a lead; the `methsearch` manual writes the same decomposition. What this note adds is the reduction to eight local checks for this family and the count that follows from it.

## 1. Setup

Number the places $1,\dots,8$ and the bells $1,\dots,8$. Bell 1 is the *treble*.

A **row** is a bijection $r$ from places to bells: $r(p)$ is the bell in place $p$. *Rounds* is the identity $e$.

A **change** $h$ is a permutation of places that swaps some disjoint adjacent pairs and fixes the rest. It is an involution, $h^2=e$, and it acts on the right: the next row is $rh$. A fixed place is said to be *made*. There are 33 changes on eight bells, not counting the one that fixes everything.

A **relabelling** $d$ is a permutation of bells. It acts on the left: $dr$ is the row $r$ with every bell $b$ renamed $d(b)$. Left and right actions commute, so $d(rh)=(dr)h$.

**The family.** Choose 16 changes $h_0,\dots,h_{15}$ and a *lead-end change* $\ell\in\{12,18\}$, where the name lists the places made. A *lead* is the sequence of 32 changes

$$h_0,h_1,\dots,h_{14},\;h_{15},\;h_{14},\dots,h_1,h_0,\;\ell .$$

Let $r_0=e,r_1,r_2,\dots$ be the rows produced by repeating the lead. We require:

- **(T)** the treble is in places $1,2,1,2,\;3,4,3,4,\;5,6,5,6,\;7,8,7,8$ in rows $r_0,\dots,r_{15}$, and in place 8 in $r_{16}$;
- **(P)** no two consecutive changes make the same place, so no bell strikes more than two blows running in one place;
- **(R)** the *lead head* $L=r_{32}$ is one of the six non-trivial lead heads of Plain Bob;
- **(C)** the *plain course*, seven leads long, has 224 different rows.

## 2. The group

As permutations, the two lead-end changes are $a=(3\,4)(5\,6)(7\,8)$ and $b=(2\,3)(4\,5)(6\,7)$. Let $D=\langle a,b\rangle$.

The product $ab$ is a 7-cycle on $\{2,\dots,8\}$, and $a,b$ are involutions, so $D$ is dihedral of order 14, usually written $D_7$. Three facts are used below:

1. every $d\in D$ fixes the treble, because $a$ and $b$ do;
2. the 7 rotations are rounds and the Plain Bob lead heads;
3. the only involutions in $D$ are its 7 reflections, because 7 is odd.

## 3. A lead is a half-lead and its mirror image

**Lemma 1.** Let $g=r_{15}\,h_{15}\,r_{15}^{-1}$. Then $r_{31-k}=g\,r_k$ for $0\le k\le 15$, and $L=g\ell$.

*Proof.* For $k=15$: $r_{16}=r_{15}h_{15}=g\,r_{15}$. If $r_{31-k}=g\,r_k$, the next change in the lead is $h_{k-1}$, so $r_{32-k}=g\,r_k h_{k-1}=g\,r_{k-1}$, because $r_k=r_{k-1}h_{k-1}$ and $h_{k-1}$ is an involution. So the claim holds down to $k=0$, which says $r_{31}=g$. Then $L=r_{31}\ell=g\ell$. $\square$

**Lemma 2.** Condition (R) holds if and only if $g\in D$ and $g\ne\ell$. In that case $g$ is a reflection, $L$ is a rotation of order 7, and $\langle L,g\rangle=D$.

*Proof.* Since $\ell\in D$, we have $L=g\ell\in D$ exactly when $g\in D$. The element $g$ is conjugate to $h_{15}\neq e$, so it is an involution, and if it lies in $D$ it is a reflection. Then $L$ is a product of two reflections, which is a rotation, and $L=e$ exactly when $g=\ell$. The rotations form a subgroup of prime order 7, so any non-trivial one generates all of them; adding a reflection gives $D$. $\square$

## 4. The course is an orbit

**Theorem 1.** Under (R), the plain course consists of the rows $d\,r_k$ with $d\in D$ and $0\le k\le 15$, each pair $(d,k)$ used exactly once.

*Proof.* Every lead applies the same changes, so lead number $j$ consists of the rows $L^j r_k$ and $L^j r_{31-k}=L^j g\,r_k$, for $0\le k\le15$ and $0\le j\le 6$. By Lemma 2, the elements $L^j$ are the 7 rotations and the elements $L^j g$ are the 7 reflections, so together they are $D$, each once. $\square$

This is the $224=14\times16$ in the figure on the page.

**Corollary.** The course is true if and only if $r_j r_i^{-1}\notin D$ for all $0\le i<j\le 15$.

*Proof.* Relabelling acts freely, so $d\,r_i=d'r_i$ only if $d=d'$. A repeat therefore needs $d\,r_i=d'r_j$ with $i\neq j$, that is $r_j r_i^{-1}=d'^{-1}d\in D$. $\square$

That is already a reduction from $\binom{224}{2}=24{,}976$ pairs of rows to $\binom{16}{2}=120$. The treble removes most of what is left.

## 5. Eight checks

**Theorem 2.** Under (T) and (R), the plain course is true if and only if, for $s=0,1,2,3$,

$$r_{4s+2}\,r_{4s}^{-1}\notin D \quad\text{and}\quad r_{4s+3}\,r_{4s+1}^{-1}\notin D .$$

*Proof.* If $r_j=d\,r_i$ with $d\in D$, then $d$ fixes the treble, so the treble is in the same place in $r_i$ and $r_j$. By (T), among rows $r_0,\dots,r_{15}$ the treble is in each of the 8 places exactly twice, in rows $4s$ and $4s+2$ or in rows $4s+1$ and $4s+3$. So of the 120 pairs in the corollary, only these eight can fail. $\square$

**Remark (what a failed check costs).** If $r_j=d_0r_i$, then $D\,r_j=D\,r_i$, so 14 rows of the course are each rung twice. Every failed check causes exactly 14 repeats.

**Remark (counting pairs directly).** In the whole course the treble is in each place in 28 rows, so $8\binom{28}{2}=3{,}024$ pairs of rows could clash. Theorem 2 replaces them with 8.

## 6. Counting

Each check in Theorem 2 lies inside one *section* of four changes, and each check on places (P) involves two neighbouring changes. So a half-lead can be extended one section at a time, remembering only the current row and the last change.

For a fixed $\ell$, let $W_s(r,h)$ be the number of ways to complete a half-lead from row $r_{4s}=r$ when the previous change was $h$. For $s\le 2$,

$$W_s(r,h)=\sum_{(x_0,x_1,x_2,x_3)} W_{s+1}(r\,x_0x_1x_2x_3,\;x_3),$$

where the sum runs over the choices for $h_{4s},\dots,h_{4s+3}$ that satisfy (T), satisfy (P) together with $h$, and pass the two checks of section $s$. In the last section $x_3$ is the half-lead change $h_{15}$, and a choice counts 1 if $g=r_{15}x_3r_{15}^{-1}$ lies in $D$ and $g\neq\ell$, and 0 otherwise.

The lead is a loop, so $\ell$ is next to $h_0$ at both ends, and $h_{15}$ is next to $h_{14}$ on both sides. By symmetry each of these needs checking once. The first is handled by starting with $\ell$ as the previous change:

$$N=\sum_{\ell\in\{12,18\}}W_0(e,\ell)=327{,}806{,}079+173{,}977{,}598=501{,}783{,}677 .$$

This is a transfer-matrix count. It is exact integer arithmetic and never lists the methods.

**Numbering.** Fix an order on the changes. The number of methods that come before a given one is a sum of values of $W$, so the table converts a method to its number and back. A uniformly random integer then gives a uniformly random method.

**Exact scores.** Suppose a score is a sum over the rows of the course of some function $f$. By Theorem 1 it equals $\sum_{k=0}^{15}\varphi(r_k)$ with $\varphi(r)=\sum_{d\in D}f(d\,r)$. It is a sum along the half-lead, so it can be carried through the recursion by replacing each count with a list of counts, one per score value. This gives the exact distribution of four-bell runs and of combination roll-ups over all $N$ methods.

The number of turns in the blue line works in the same way. Whether the bell in a given place changes its motion between two consecutive changes depends only on those two changes. Since $L$ is a 7-cycle on the working bells, one bell does the work of all seven over the course, so the turns of one bell in a course equal the turns of all seven in a lead.

## 7. The two rules

Smith's published total comes from `methsearch` with its default test for truth. That test requires that no row repeats within *one lead*, and that the next lead head has not already been rung in that lead.

**Proposition.** Under (T) and (R), Smith's rule is equivalent to eight checks on the same eight pairs, with $D$ replaced by smaller sets:

$$r_2\,r_0^{-1}\notin\{e,\;g,\;\ell,\;g\ell\},\qquad r_j\,r_i^{-1}\notin\{e,\,g\}\ \text{ for the other seven pairs.}$$

*Proof.* By Lemma 1 the rows of one lead are $r_k$ and $g\,r_k$. The argument of Theorem 2, with the group $\{e,g\}$ in place of $D$, gives $r_jr_i^{-1}\notin\{e,g\}$ for the eight pairs. The next lead head $L=g\ell$ has the treble in first place, and the only rows of the lead with the treble there are $r_0=e$, $r_2$, $g\,r_2$ and $g$. We have $L\neq e$ by (R), and $L\neq g$ because $\ell\neq e$. So the extra condition is $r_2\neq L$ and $g\,r_2\neq L$, that is $r_2\neq g\ell$ and $r_2\neq\ell$. $\square$

Every element listed lies in $D$, so our rule implies Smith's. The reverse fails: a row can repeat in a *different* lead. That is the whole difference between the totals.

| Rule | What each check forbids | Methods |
|---|---|---|
| Plain course true (this project) | all 14 elements of $D$ | 501,783,677 |
| One lead true, next lead head new (Smith) | 4 elements in the first check, 2 in the others | 541,822,598 |

Every method that is true under our rule passes Smith's. About 7.4% of the methods that pass his repeat a row somewhere in their own plain course.

## 8. How the claims were tested

A proof can be right while a program is wrong, so the code is tested separately.

- On six bells the same argument applies with $D_5$ and 12 half-lead rows. A brute force that shares no code with the main program rings every candidate and finds the same 1,567 methods, and the same 2,338 under Smith's rule.
- On eight bells the count under Smith's rule equals the number he published from a full listing.
- The tests ring random methods row by row and compare the result with Theorems 1 and 2, including the 14 repeats per failed check.

The code is in `src/unrung/core.py`; the brute force is in `src/unrung/brute.py`.
