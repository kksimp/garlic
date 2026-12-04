var ec=function(e,t){for(var r=t.length;r;)e=33*e^t.charCodeAt(--r);return e};
console.log(ec(5381, "hello world .a{color:red}"), ec(5381, "héllo"));
var s = "abc"; console.log(s.charCodeAt(1), s.charCodeAt(5), s.charCodeAt(1.5), s.charCodeAt(-1), s.charCodeAt(), s.charCodeAt("2"));
String.prototype.charCodeAt = function () { return 7; }; console.log(s.charCodeAt(0));
