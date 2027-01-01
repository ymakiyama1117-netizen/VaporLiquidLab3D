# 物性の出典、回帰と予測の検証

流動モデルでは段ごとの計算圧力を気液平衡に渡します。以下の実測照合は 101.3 kPa で行いました。ほかの圧力での混合物の平衡予測、流速・圧損・伝熱と代表泡の仮定はこの照合の対象外です。組成・温度で変わる液密度、粘度、表面張力の基準値・混合則と仮定については [流動の計算と限界](FLOW.md) も参照してください。

## データの採否

H.-S. Lai, Y.-F. Lin, C.-H. Tu, J. Chem. Thermodynamics 68 (2014) 13–19, [DOI 10.1016/j.jct.2013.08.020](https://doi.org/10.1016/j.jct.2013.08.020) の [NIST ThermoML](https://trc.nist.gov/ThermoML/10.1016/j.jct.2013.08.020.html) を使用しました。Data distributed through the Journal of Chemical Thermodynamics ThermoML Archive. 固定圧力 101.3 kPa で水・エタノール・1,3-プロパンジオールの三組の二成分系と三成分系がそろいます。三成分の液は実験計画上 PDO 10、30、50 質量%の系列です。アプリの UI と回帰はモル分率です。

[原論文の公開概要](https://www.sciencedirect.com/science/article/abs/pii/S0021961413003005) は NRTL などの係数を報告しています。公開範囲と ThermoML からは全組の数表、方向、温度依存性、および三成分を回帰に含めない条件をまとめて確認できませんでした。論文の係数は未取得です。ここで使用するのは独自の二成分回帰値です。三成分の実測値は評価専用で係数、重み、モデル選択の調整に使っていません。UNIFAC の係数は使っていません。

[NIST/TRC の説明と引用指針](https://www.nist.gov/mml/acmd/trc/thermoml) に従い出典を記載しました。出版社の許諾で公開されたアーカイブで、NIST/TRC の確認はデータ表現の完全性・正確性を対象とし、測定品質の批判的評価を意味しません。原表、JSON、論文の画像は再配布しません。参照した公開相関の数式と必要な物性定数のみをコードで使っています。出典のデータベース自体に対する権利は各提供者のものです。

ThermoML 規格の参考文献は M. Frenkel, R. D. Chirico, V. Diky, Q. Dong, K. N. Marsh, J. H. Dymond, W. A. Wakeham, S. E. Stein, E. Koenigsberger, A. R. Goodwin, Pure Appl. Chem. 78 (2006) 541–612, [DOI 10.1351/pac200678030541](https://doi.org/10.1351/pac200678030541) です。

## 純成分の扱い

|成分|飽和蒸気圧|液 Cp、J/(mol K)|蒸発潜熱、kJ/mol|
|---|---|---:|---:|
|水|[Wagner & Pruß、IAPWS 1992](https://srd.nist.gov/jpcrdreprint/1.555926.pdf)、三重点から臨界点 647.096 K|75.3|40.65|
|エタノール|[NIST WebBook, Ambrose & Sprake ほか](https://webbook.nist.gov/cgi/cbook.cgi?ID=C64175&Mask=6)、Antoine 292.77～366.63 K と 364.8～513.91 K、重複域の log 圧を線形接続|112.4|38.56|
|1,3-PDO|[NIST WebBook, Stull](https://webbook.nist.gov/cgi/cbook.cgi?ID=C504632&Mask=4)、Antoine 332.6～487.4 K|176.62|60.4|

- 熱容量は約 298 K、潜熱は水で常圧沸点、エタノールで 351.5 K、PDO で 460 K の代表値を全域に固定。水の値は [SDSU Chemistry 410B](https://chemistry.sdsu.edu/courses/CHEM410/exams/mt5-sol_410B_2008S.pdf)、エタノールは上記 WebBook の Petrov ほか、Majer & Svoboda、PDO の Cp は [Int. J. Thermophys. 表2](https://link.springer.com/article/10.1007/s10765-014-1632-2/tables/2) の 1,3PrD、潜熱は WebBook の Schierholtz & Staples を参照しました。熱容量や潜熱の温度変化は未検証です。特に高温側で熱負荷と滞留時間がずれます。
- Antoine は log₁₀(P/bar) = A − B/(T/K + C)。アプリ内では kPa へ変換。探索範囲 330～500 K には PDO の相関範囲外が含まれます。純 PDO の計算沸点は上端を約 0.17 K 超え、わずかな外挿です。低温原料をこの式で蒸発させる処理はありません。
- [純物性試験](tests/pure.cjs) で 101.3 kPa の計算沸点は順に 373.117、351.447、487.572 K。Lai ほかの水・エタノール純成分値 373.15、351.45 K および WebBook の PDO の通常沸点 487 ± 3 K と比較しました。通常沸点と採用圧には 0.025 kPa の差があります。
- 350 K の水の蒸気圧は 41.683 kPa で、[別相関 Bridgeman & Aldrich](https://webbook.nist.gov/cgi/cbook.cgi?ID=C7732185&Mask=4) の 41.642 に対し +0.099%。同温度のエタノールは 95.638 kPa で Kretschmer & Wiebe の 95.621 に対し +0.019%。
- **低圧の PDO は不確かです。** 383.2 K では 2.086 kPa となり、上記 WebBook の Weast & Grasselli の 1.6 kPa に対し +30.4%。単一の低圧参照点での差であり、相関全体の誤差範囲を意味しません。気相中の微量 PDO の定量、製品規格や回収率判断には不適切です。

## NRTL の定義と回帰

圧力固定、理想気体、Poynting 補正なしとします。[NRTL の式の表記](https://thermo.readthedocs.io/thermo.nrtl.html) と同じく τᵢⱼ は無次元、T は K。Bᵢⱼ のみを回帰し、α = 0.30 は全組共通に仮定。対角項のゼロは定義によるものです。未取得の相互作用係数の代入はありません。

```text
tau_ij = B_ij/T
G_ij = exp(-0.30 tau_ij)
D_j = sum_k x_k G_kj
A_j = sum_k x_k G_kj tau_kj / D_j
ln gamma_i = A_i + sum_j x_j G_ij (tau_ij - A_j) / D_j
P = sum_i x_i gamma_i Psat_i(T)
y_i = x_i gamma_i Psat_i(T) / P
```

泡点は対数圧力残差を挟み撃ち付き割線法で解きます。前回の泡点は初期推定だけに使用。理想溶液は全 γᵢ = 1。二成分それぞれで、軽い方の成分 i に対し Σ[(ΔT / 1 K)² + (Δyᵢ / 0.01)²] を最小化。重みは教育用の数値スケールであり測定分散ではありません。各 B の制約は ±3000 K、3通りの初期値のうち目的関数が最小の解を選択。列と行を入れ替えないでください。

|回帰 Bᵢⱼ (K) ・ 行 i、列 j|水|エタノール|1,3-PDO|
|---|---:|---:|---:|
|水|0|688.41443|584.69643|
|エタノール|−63.55089|0|−93.40641|
|1,3-PDO|−323.44569|293.02341|0|

## 計算との比較

MAE は平均絶対誤差、y はモル分率。二成分は純成分端点を含む回帰内の再現性で、独立した検証ではありません。三成分は同一論文で測られた別の混合系です。気相の PDO は 1 − y水 − yエタノール で求めるため丸めの影響を受けます。

|対象|点数|実測温度 K|T MAE K|最大絶対温度差 K|水 y MAE|エタノール y MAE|PDO y MAE|
|---|---:|---|---:|---:|---:|---:|---:|
|水＋エタノール|16|351.33～373.15|0.101|0.389|0.00279|0.00279|—|
|エタノール＋PDO|18|351.45～441.03|0.519|1.348|—|0.00313|0.00313|
|水＋PDO|17|373.15～446.27|0.117|0.526|0.00278|—|0.00278|
|三成分予測 NRTL|39|353.16～375.81|1.232|3.078|0.00959|0.00921|0.00123|
|三成分予測 理想溶液|39|同上|4.991|10.300|0.07257|0.07262|0.00158|

測定値を直接補間していません。三成分の検証範囲は狭く、起動中の PDO に富んだ高温域、極端組成や微量成分の予測、その他圧力での精度を保証できません。

## 再現

[指定論文の JSON](https://trc.nist.gov/ThermoML/10.1016/j.jct.2013.08.020.json) をリポジトリ外に保存し、Python 3.12、NumPy 2.1.3、SciPy 1.14.1 と Node.js で次を実行します。

```sh
python tools/fit.py /path/to/j.jct.2013.08.020.json --check
```

セット 9/10、13/14、15/16 を温度と気相組成で対応させた後、回帰を終えてからセット 17 を評価。Python は NumPy の行列演算と Brent 法、C はループと割線法です。二成分51、三成分39、純成分3入力の両モデルで、二実装間の最大差は T で 2.5×10⁻⁹ K 以下、y で 6.1×10⁻¹² 以下でした。同じ式の実装整合性の試験です。
