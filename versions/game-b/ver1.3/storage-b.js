/* game-b（もう1パターン）だけのファイル。
 * game/ と game-b/ は同じサイト（GitHub Pages）にあるので、そのままだと名前・遊んだ記録・星などを同じ場所に覚えてしまう。
 * ここで、このページの localStorage のキーの頭に「b:」をつけ、今のゲーム（game/）の記録と分ける。
 * （ゲームが使うのは getItem・setItem・removeItem だけ。index.html でいちばん先に読みこむ） */
(function () {
  var P = "b:";
  try {
    var SP = Storage.prototype;
    var get = SP.getItem, set = SP.setItem, rm = SP.removeItem;
    var local = window.localStorage;
    SP.getItem = function (k) { return get.call(this, this === local ? P + k : k); };
    SP.setItem = function (k, v) { return set.call(this, this === local ? P + k : k, v); };
    SP.removeItem = function (k) { return rm.call(this, this === local ? P + k : k); };
  } catch (e) {}
})();
